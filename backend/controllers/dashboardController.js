const { pool } = require('../config/db');
const {
    todayISO,
    addDaysISO,
    calculateProductivityScore,
    recomputeUserStreaks,
    evaluateAchievements,
    refreshSmartNotifications
} = require('../services/productivityService');

async function getDashboardOverview(req, res) {
    try {
        const userId = req.userId;
        const today = todayISO();
        const weekAgo = addDaysISO(today, -6);
        const monthAgo = addDaysISO(today, -29);

        await refreshSmartNotifications(userId);
        const streaks = await recomputeUserStreaks(userId);

        const [[user]] = await pool.query(
            `SELECT id, full_name, email, reward_points, current_streak, longest_streak, theme_preference
             FROM users WHERE id = ?`,
            [userId]
        );

        const [[todayMetric]] = await pool.query(
            `SELECT * FROM daily_metrics WHERE user_id = ? AND log_date = ?`,
            [userId, today]
        );

        const [[weeklyAgg]] = await pool.query(
            `SELECT
                COUNT(*) AS days_logged,
                COALESCE(ROUND(AVG(productivity_score)), 0) AS avg_score,
                COALESCE(SUM(study_hours), 0) AS total_study,
                COALESCE(ROUND(AVG(sleep_hours), 1), 0) AS avg_sleep,
                COALESCE(SUM(workout_minutes), 0) AS total_workout,
                COALESCE(SUM(reading_minutes), 0) AS total_reading,
                COALESCE(ROUND(AVG(screen_time_hours), 1), 0) AS avg_screen
             FROM daily_metrics
             WHERE user_id = ? AND log_date BETWEEN ? AND ?`,
            [userId, weekAgo, today]
        );

        const [[monthlyAgg]] = await pool.query(
            `SELECT
                COUNT(*) AS days_logged,
                COALESCE(ROUND(AVG(productivity_score)), 0) AS avg_score,
                COALESCE(SUM(study_hours), 0) AS total_study
             FROM daily_metrics
             WHERE user_id = ? AND log_date BETWEEN ? AND ?`,
            [userId, monthAgo, today]
        );

        const [[habitCounts]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM habits WHERE user_id = ? AND is_active = 1) AS active_habits,
                (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND completed = 1) AS total_completed_all_time,
                (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND record_date = ? AND completed = 1) AS completed_today`,
            [userId, userId, userId, today]
        );

        const [[goalAgg]] = await pool.query(
            `SELECT
                COUNT(*) AS total_goals,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_goals,
                COALESCE(ROUND(AVG(LEAST(100, (current_value / NULLIF(target_value, 0)) * 100))), 0) AS avg_completion_pct
             FROM goals
             WHERE user_id = ?`,
            [userId]
        );

        const [recentHabitLogs] = await pool.query(
            `SELECT hr.record_date, hr.completed, h.title, h.category, h.points_reward
             FROM habit_records hr
             JOIN habits h ON h.id = hr.habit_id
             WHERE hr.user_id = ? AND hr.completed = 1
             ORDER BY hr.updated_at DESC
             LIMIT 6`,
            [userId]
        );

        const [recentJournals] = await pool.query(
            `SELECT id, entry_date, mood, title
             FROM journal_entries
             WHERE user_id = ?
             ORDER BY entry_date DESC, id DESC
             LIMIT 4`,
            [userId]
        );

        const [[unreadNotif]] = await pool.query(
            `SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0`,
            [userId]
        );

        return res.json({
            success: true,
            today,
            user: {
                ...user,
                current_streak: streaks.currentStreak,
                longest_streak: streaks.longestStreak
            },
            todayMetrics: todayMetric || {
                log_date: today,
                study_hours: 0,
                sleep_hours: 0,
                workout_minutes: 0,
                reading_minutes: 0,
                screen_time_hours: 0,
                habits_completed_count: Number(habitCounts.completed_today || 0),
                habits_total_count: Number(habitCounts.active_habits || 0),
                productivity_score: 0
            },
            weeklySummary: weeklyAgg,
            monthlySummary: monthlyAgg,
            habitStats: habitCounts,
            goalStats: goalAgg,
            recentActivity: {
                habits: recentHabitLogs,
                journals: recentJournals
            },
            unreadNotifications: Number(unreadNotif.unread_count || 0)
        });
    } catch (err) {
        console.error('Dashboard error:', err);
        return res.status(500).json({ success: false, message: 'Failed to load dashboard data.' });
    }
}

async function upsertDailyMetrics(req, res) {
    try {
        const userId = req.userId;
        const dateStr = req.body.log_date || todayISO();
        const study_hours = Math.max(0, Math.min(24, Number(req.body.study_hours || 0)));
        const sleep_hours = Math.max(0, Math.min(24, Number(req.body.sleep_hours || 0)));
        const workout_minutes = Math.max(0, Math.min(600, Number(req.body.workout_minutes || 0)));
        const reading_minutes = Math.max(0, Math.min(600, Number(req.body.reading_minutes || 0)));
        const screen_time_hours = Math.max(0, Math.min(24, Number(req.body.screen_time_hours || 0)));

        const [[habitCounts]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM habits WHERE user_id = ? AND is_active = 1) AS active_habits,
                (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND record_date = ? AND completed = 1) AS completed_habits`,
            [userId, userId, dateStr]
        );

        const activeHabits = Number(habitCounts.active_habits || 0);
        const completedHabits = Number(habitCounts.completed_habits || 0);

        const score = calculateProductivityScore({
            study_hours,
            sleep_hours,
            workout_minutes,
            reading_minutes,
            screen_time_hours,
            habits_completed_count: completedHabits,
            habits_total_count: activeHabits
        });

        await pool.query(
            `INSERT INTO daily_metrics
                (user_id, log_date, study_hours, sleep_hours, workout_minutes, reading_minutes, screen_time_hours, habits_completed_count, habits_total_count, productivity_score)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                study_hours = VALUES(study_hours),
                sleep_hours = VALUES(sleep_hours),
                workout_minutes = VALUES(workout_minutes),
                reading_minutes = VALUES(reading_minutes),
                screen_time_hours = VALUES(screen_time_hours),
                habits_completed_count = VALUES(habits_completed_count),
                habits_total_count = VALUES(habits_total_count),
                productivity_score = VALUES(productivity_score)`,
            [
                userId,
                dateStr,
                study_hours,
                sleep_hours,
                workout_minutes,
                reading_minutes,
                screen_time_hours,
                completedHabits,
                activeHabits,
                score
            ]
        );

        // Sync matching daily goals automatically
        await pool.query(
            `UPDATE goals SET current_value = ?, status = IF(? >= target_value, 'completed', status)
             WHERE user_id = ? AND goal_type = 'daily' AND metric_key = 'study_hours'`,
            [study_hours, study_hours, userId]
        );
        await pool.query(
            `UPDATE goals SET current_value = ?, status = IF(? >= target_value, 'completed', status)
             WHERE user_id = ? AND goal_type = 'daily' AND metric_key = 'sleep_hours'`,
            [sleep_hours, sleep_hours, userId]
        );
        await pool.query(
            `UPDATE goals SET current_value = ?, status = IF(? >= target_value, 'completed', status)
             WHERE user_id = ? AND goal_type = 'daily' AND metric_key = 'workout_minutes'`,
            [workout_minutes, workout_minutes, userId]
        );
        await pool.query(
            `UPDATE goals SET current_value = ?, status = IF(? >= target_value, 'completed', status)
             WHERE user_id = ? AND goal_type = 'daily' AND metric_key = 'reading_minutes'`,
            [reading_minutes, reading_minutes, userId]
        );

        await pool.query(
            `UPDATE productivity_predictions SET actual_score = ? WHERE user_id = ? AND target_date = ?`,
            [score, userId, dateStr]
        );

        const unlocked = await evaluateAchievements(userId);

        return res.json({
            success: true,
            message: 'Daily metrics saved and productivity score updated.',
            productivity_score: score,
            newlyUnlockedAchievements: unlocked
        });
    } catch (err) {
        console.error('upsertDailyMetrics error:', err);
        return res.status(500).json({ success: false, message: 'Failed to save daily metrics.' });
    }
}

module.exports = { getDashboardOverview, upsertDailyMetrics };
