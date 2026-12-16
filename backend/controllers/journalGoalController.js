const { pool } = require('../config/db');
const {
    todayISO,
    evaluateAchievements,
    generateSmartGoalRecommendations
} = require('../services/productivityService');

// --- JOURNAL ---
async function getJournals(req, res) {
    try {
        const [rows] = await pool.query(
            `SELECT * FROM journal_entries WHERE user_id = ? ORDER BY entry_date DESC, id DESC LIMIT 50`,
            [req.userId]
        );
        return res.json({ success: true, entries: rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to load journal entries.' });
    }
}

async function createJournal(req, res) {
    try {
        const { entry_date, mood, title, content, tags } = req.body;
        if (!title || !content) {
            return res.status(400).json({ success: false, message: 'Journal title and content are required.' });
        }
        const validMoods = ['energized', 'focused', 'neutral', 'tired', 'stressed'];
        const safeMood = validMoods.includes(mood) ? mood : 'neutral';
        const dateStr = entry_date || todayISO();

        const [result] = await pool.query(
            `INSERT INTO journal_entries (user_id, entry_date, mood, title, content, tags)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [req.userId, dateStr, safeMood, String(title).trim(), String(content).trim(), tags ? String(tags).trim() : null]
        );

        await pool.query(`UPDATE users SET reward_points = reward_points + 10 WHERE id = ?`, [req.userId]);
        const unlocked = await evaluateAchievements(req.userId);

        return res.status(201).json({
            success: true,
            message: 'Journal entry saved (+10 pts).',
            entryId: result.insertId,
            newlyUnlockedAchievements: unlocked
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to save journal entry.' });
    }
}

async function deleteJournal(req, res) {
    try {
        const [result] = await pool.query(
            `DELETE FROM journal_entries WHERE id = ? AND user_id = ?`,
            [Number(req.params.id), req.userId]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Entry not found.' });
        }
        return res.json({ success: true, message: 'Journal entry deleted.' });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to delete entry.' });
    }
}

// --- GOALS & SMART RECOMMENDATIONS ---
async function getGoals(req, res) {
    try {
        const [goals] = await pool.query(
            `SELECT * FROM goals WHERE user_id = ? ORDER BY FIELD(status, 'active', 'completed', 'missed'), created_at DESC`,
            [req.userId]
        );
        const recommendations = await generateSmartGoalRecommendations(req.userId);
        return res.json({ success: true, goals, recommendations });
    } catch (err) {
        console.error('getGoals error:', err);
        return res.status(500).json({ success: false, message: 'Failed to fetch goals.' });
    }
}

async function createGoal(req, res) {
    try {
        const { title, description, goal_type, metric_key, target_value, deadline, is_ai_recommended } = req.body;
        if (!title) {
            return res.status(400).json({ success: false, message: 'Goal title is required.' });
        }
        const allowedTypes = ['daily', 'weekly', 'monthly'];
        const safeType = allowedTypes.includes(goal_type) ? goal_type : 'weekly';
        const allowedMetrics = ['study_hours', 'sleep_hours', 'workout_minutes', 'reading_minutes', 'screen_time_max', 'habit_completions', 'custom'];
        const safeMetric = allowedMetrics.includes(metric_key) ? metric_key : 'custom';
        const safeTarget = Math.max(0.1, Number(target_value || 1));

        const [result] = await pool.query(
            `INSERT INTO goals (user_id, title, description, goal_type, metric_key, target_value, deadline, is_ai_recommended)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                req.userId,
                String(title).trim(),
                description ? String(description).trim() : null,
                safeType,
                safeMetric,
                safeTarget,
                deadline || null,
                is_ai_recommended ? 1 : 0
            ]
        );

        return res.status(201).json({ success: true, message: 'Goal created.', goalId: result.insertId });
    } catch (err) {
        console.error('createGoal error:', err);
        return res.status(500).json({ success: false, message: 'Failed to create goal.' });
    }
}

async function updateGoalProgress(req, res) {
    try {
        const goalId = Number(req.params.id);
        const [rows] = await pool.query(`SELECT * FROM goals WHERE id = ? AND user_id = ?`, [goalId, req.userId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Goal not found.' });
        }

        const goal = rows[0];
        const newVal = req.body.current_value !== undefined
            ? Math.max(0, Number(req.body.current_value))
            : Number(goal.target_value);

        const isCompleted = newVal >= Number(goal.target_value);
        const newStatus = isCompleted ? 'completed' : 'active';

        await pool.query(
            `UPDATE goals SET current_value = ?, status = ? WHERE id = ? AND user_id = ?`,
            [newVal, newStatus, goalId, req.userId]
        );

        if (isCompleted && goal.status !== 'completed') {
            await pool.query(`UPDATE users SET reward_points = reward_points + 40 WHERE id = ?`, [req.userId]);
        }

        const unlocked = await evaluateAchievements(req.userId);
        return res.json({
            success: true,
            message: isCompleted ? 'Goal completed (+40 pts)!' : 'Goal progress updated.',
            newlyUnlockedAchievements: unlocked
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to update goal.' });
    }
}

async function deleteGoal(req, res) {
    try {
        await pool.query(`DELETE FROM goals WHERE id = ? AND user_id = ?`, [Number(req.params.id), req.userId]);
        return res.json({ success: true, message: 'Goal removed.' });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to delete goal.' });
    }
}

module.exports = {
    getJournals,
    createJournal,
    deleteJournal,
    getGoals,
    createGoal,
    updateGoalProgress,
    deleteGoal
};
