const { pool } = require('../config/db');
const {
    todayISO,
    addDaysISO,
    syncDailyMetricForDate,
    recomputeUserStreaks,
    evaluateAchievements
} = require('../services/productivityService');

function computeSingleHabitStreak(completedDatesDesc, today, yesterday) {
    if (!completedDatesDesc.length) return 0;
    if (completedDatesDesc[0] !== today && completedDatesDesc[0] !== yesterday) return 0;
    let streak = 1;
    for (let i = 0; i < completedDatesDesc.length - 1; i++) {
        const expectedPrev = addDaysISO(completedDatesDesc[i], -1);
        if (completedDatesDesc[i + 1] === expectedPrev) {
            streak += 1;
        } else {
            break;
        }
    }
    return streak;
}

async function getHabits(req, res) {
    try {
        const userId = req.userId;
        const dateStr = req.query.date || todayISO();
        const today = todayISO();
        const yesterday = addDaysISO(today, -1);
        const thirtyDaysAgo = addDaysISO(today, -29);

        const [habits] = await pool.query(
            `SELECT * FROM habits WHERE user_id = ? AND is_active = 1 ORDER BY created_at DESC`,
            [userId]
        );

        const [records] = await pool.query(
            `SELECT habit_id, record_date, completed
             FROM habit_records
             WHERE user_id = ? AND completed = 1
             ORDER BY record_date DESC`,
            [userId]
        );

        const byHabit = new Map();
        for (const r of records) {
            if (!byHabit.has(r.habit_id)) byHabit.set(r.habit_id, []);
            byHabit.get(r.habit_id).push(r.record_date);
        }

        const enriched = habits.map((h) => {
            const datesDesc = byHabit.get(h.id) || [];
            const completedOnSelectedDate = datesDesc.includes(dateStr);
            const last30Count = datesDesc.filter(d => d >= thirtyDaysAgo && d <= today).length;
            const completionPct = Math.round((last30Count / 30) * 100);
            const habitStreak = computeSingleHabitStreak(datesDesc, today, yesterday);

            return {
                ...h,
                completedToday: completedOnSelectedDate,
                habitStreak,
                totalCompletions: datesDesc.length,
                completionPercentage30d: completionPct,
                missedDays30d: Math.max(0, 30 - last30Count)
            };
        });

        return res.json({ success: true, date: dateStr, habits: enriched });
    } catch (err) {
        console.error('getHabits error:', err);
        return res.status(500).json({ success: false, message: 'Failed to load habits.' });
    }
}

async function createHabit(req, res) {
    try {
        const userId = req.userId;
        const { title, category, target_frequency, points_reward, color_hex } = req.body;
        if (!title || !String(title).trim()) {
            return res.status(400).json({ success: false, message: 'Habit title is required.' });
        }

        const allowedCats = ['study', 'health', 'fitness', 'reading', 'mindfulness', 'digital_detox', 'other'];
        const safeCat = allowedCats.includes(category) ? category : 'other';
        const allowedFreq = ['daily', 'weekdays', 'weekends'];
        const safeFreq = allowedFreq.includes(target_frequency) ? target_frequency : 'daily';
        const safePoints = Math.min(100, Math.max(5, Number(points_reward || 15)));
        const safeColor = /^#[0-9A-Fa-f]{6}$/.test(color_hex || '') ? color_hex : '#6366f1';

        const [result] = await pool.query(
            `INSERT INTO habits (user_id, title, category, target_frequency, points_reward, color_hex)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [userId, String(title).trim(), safeCat, safeFreq, safePoints, safeColor]
        );

        await syncDailyMetricForDate(userId, todayISO());

        return res.status(201).json({
            success: true,
            message: 'Habit created successfully.',
            habitId: result.insertId
        });
    } catch (err) {
        console.error('createHabit error:', err);
        return res.status(500).json({ success: false, message: 'Failed to create habit.' });
    }
}

async function updateHabit(req, res) {
    try {
        const userId = req.userId;
        const habitId = Number(req.params.id);
        const { title, category, target_frequency, points_reward, color_hex } = req.body;

        const [existing] = await pool.query(
            `SELECT id FROM habits WHERE id = ? AND user_id = ? AND is_active = 1`,
            [habitId, userId]
        );
        if (existing.length === 0) {
            return res.status(404).json({ success: false, message: 'Habit not found.' });
        }

        const allowedCats = ['study', 'health', 'fitness', 'reading', 'mindfulness', 'digital_detox', 'other'];
        const safeCat = allowedCats.includes(category) ? category : 'other';
        const allowedFreq = ['daily', 'weekdays', 'weekends'];
        const safeFreq = allowedFreq.includes(target_frequency) ? target_frequency : 'daily';
        const safePoints = Math.min(100, Math.max(5, Number(points_reward || 15)));
        const safeColor = /^#[0-9A-Fa-f]{6}$/.test(color_hex || '') ? color_hex : '#6366f1';

        await pool.query(
            `UPDATE habits
             SET title = ?, category = ?, target_frequency = ?, points_reward = ?, color_hex = ?
             WHERE id = ? AND user_id = ?`,
            [String(title).trim(), safeCat, safeFreq, safePoints, safeColor, habitId, userId]
        );

        return res.json({ success: true, message: 'Habit updated successfully.' });
    } catch (err) {
        console.error('updateHabit error:', err);
        return res.status(500).json({ success: false, message: 'Failed to update habit.' });
    }
}

async function deleteHabit(req, res) {
    try {
        const userId = req.userId;
        const habitId = Number(req.params.id);

        const [result] = await pool.query(
            `UPDATE habits SET is_active = 0 WHERE id = ? AND user_id = ?`,
            [habitId, userId]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Habit not found.' });
        }

        await syncDailyMetricForDate(userId, todayISO());
        return res.json({ success: true, message: 'Habit deleted.' });
    } catch (err) {
        console.error('deleteHabit error:', err);
        return res.status(500).json({ success: false, message: 'Failed to delete habit.' });
    }
}

async function toggleHabitCheckin(req, res) {
    try {
        const userId = req.userId;
        const habitId = Number(req.params.id);
        const dateStr = req.body.date || todayISO();

        const [habitRows] = await pool.query(
            `SELECT id, points_reward FROM habits WHERE id = ? AND user_id = ? AND is_active = 1`,
            [habitId, userId]
        );
        if (habitRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Habit not found.' });
        }

        const pointsReward = Number(habitRows[0].points_reward || 15);
        const [existing] = await pool.query(
            `SELECT id, completed FROM habit_records WHERE user_id = ? AND habit_id = ? AND record_date = ?`,
            [userId, habitId, dateStr]
        );

        let newCompleted = 1;
        if (existing.length > 0) {
            newCompleted = existing[0].completed === 1 ? 0 : 1;
            await pool.query(
                `UPDATE habit_records SET completed = ? WHERE id = ?`,
                [newCompleted, existing[0].id]
            );
        } else {
            await pool.query(
                `INSERT INTO habit_records (user_id, habit_id, record_date, completed) VALUES (?, ?, ?, 1)`,
                [userId, habitId, dateStr]
            );
        }

        const pointDelta = newCompleted === 1 ? pointsReward : -pointsReward;
        await pool.query(
            `UPDATE users SET reward_points = GREATEST(0, reward_points + ?) WHERE id = ?`,
            [pointDelta, userId]
        );

        const score = await syncDailyMetricForDate(userId, dateStr);
        const streaks = await recomputeUserStreaks(userId);
        const unlocked = await evaluateAchievements(userId);

        return res.json({
            success: true,
            completed: Boolean(newCompleted),
            pointDelta,
            productivityScore: score,
            streaks,
            newlyUnlockedAchievements: unlocked
        });
    } catch (err) {
        console.error('toggleHabitCheckin error:', err);
        return res.status(500).json({ success: false, message: 'Failed to update habit check-in.' });
    }
}

async function getHabitCalendarAndHeatmap(req, res) {
    try {
        const userId = req.userId;
        const today = todayISO();
        const yearAgo = addDaysISO(today, -364);

        const [rows] = await pool.query(
            `SELECT record_date, COUNT(*) AS completed_count
             FROM habit_records
             WHERE user_id = ? AND completed = 1 AND record_date BETWEEN ? AND ?
             GROUP BY record_date
             ORDER BY record_date ASC`,
            [userId, yearAgo, today]
        );

        const [scoreRows] = await pool.query(
            `SELECT log_date, productivity_score
             FROM daily_metrics
             WHERE user_id = ? AND log_date BETWEEN ? AND ?
             ORDER BY log_date ASC`,
            [userId, yearAgo, today]
        );

        return res.json({
            success: true,
            startDate: yearAgo,
            endDate: today,
            completionsByDate: rows,
            scoresByDate: scoreRows
        });
    } catch (err) {
        console.error('getHabitCalendarAndHeatmap error:', err);
        return res.status(500).json({ success: false, message: 'Failed to fetch heatmap data.' });
    }
}

module.exports = {
    getHabits,
    createHabit,
    updateHabit,
    deleteHabit,
    toggleHabitCheckin,
    getHabitCalendarAndHeatmap
};
