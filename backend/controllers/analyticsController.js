const { pool } = require('../config/db');
const {
    todayISO,
    addDaysISO,
    analyzeBehaviorPatterns,
    evaluateAchievements,
    refreshSmartNotifications
} = require('../services/productivityService');

async function getAnalyticsData(req, res) {
    try {
        const userId = req.userId;
        const today = todayISO();
        const thirtyDaysAgo = addDaysISO(today, -29);
        const ninetyDaysAgo = addDaysISO(today, -89);

        const [dailySeries] = await pool.query(
            `SELECT log_date, study_hours, sleep_hours, workout_minutes, reading_minutes,
                    screen_time_hours, habits_completed_count, habits_total_count, productivity_score
             FROM daily_metrics
             WHERE user_id = ? AND log_date BETWEEN ? AND ?
             ORDER BY log_date ASC`,
            [userId, thirtyDaysAgo, today]
        );

        const [monthlyTrend] = await pool.query(
            `SELECT DATE_FORMAT(log_date, '%Y-%m') AS month_key,
                    ROUND(AVG(productivity_score), 1) AS avg_score,
                    ROUND(SUM(study_hours), 1) AS total_study,
                    ROUND(AVG(sleep_hours), 1) AS avg_sleep
             FROM daily_metrics
             WHERE user_id = ? AND log_date >= ?
             GROUP BY month_key
             ORDER BY month_key ASC`,
            [userId, ninetyDaysAgo]
        );

        const [habitBreakdown] = await pool.query(
            `SELECT h.id, h.title, h.category, h.color_hex,
                    COALESCE(SUM(hr.completed), 0) AS completed_count
             FROM habits h
             LEFT JOIN habit_records hr ON hr.habit_id = h.id AND hr.user_id = h.user_id AND hr.record_date >= ?
             WHERE h.user_id = ? AND h.is_active = 1
             GROUP BY h.id, h.title, h.category, h.color_hex
             ORDER BY completed_count DESC`,
            [thirtyDaysAgo, userId]
        );

        const [predictions] = await pool.query(
            `SELECT target_date, predicted_score, actual_score, model_name, r2_score, mae_score
             FROM productivity_predictions
             WHERE user_id = ?
             ORDER BY target_date ASC
             LIMIT 30`,
            [userId]
        );

        const patterns = await analyzeBehaviorPatterns(userId);

        return res.json({
            success: true,
            dailySeries,
            monthlyTrend,
            habitBreakdown,
            predictions,
            patterns
        });
    } catch (err) {
        console.error('getAnalyticsData error:', err);
        return res.status(500).json({ success: false, message: 'Failed to load analytics data.' });
    }
}

async function getGamification(req, res) {
    try {
        const userId = req.userId;
        await evaluateAchievements(userId);

        const [[user]] = await pool.query(
            `SELECT reward_points, current_streak, longest_streak FROM users WHERE id = ?`,
            [userId]
        );

        const [achievements] = await pool.query(
            `SELECT a.*, ua.unlocked_at
             FROM achievements a
             LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
             ORDER BY a.points_bonus ASC`,
            [userId]
        );

        const today = todayISO();
        const weekAgo = addDaysISO(today, -6);

        const [[weeklyProgress]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND completed = 1 AND record_date BETWEEN ? AND ?) AS week_habit_completions,
                (SELECT COALESCE(SUM(study_hours), 0) FROM daily_metrics WHERE user_id = ? AND log_date BETWEEN ? AND ?) AS week_study_hours,
                (SELECT COUNT(*) FROM daily_metrics WHERE user_id = ? AND productivity_score >= 75 AND log_date BETWEEN ? AND ?) AS high_score_days`,
            [userId, weekAgo, today, userId, weekAgo, today, userId, weekAgo, today]
        );

        const weeklyChallenges = [
            {
                id: 'wc_habits',
                title: '15 Habit Check-ins This Week',
                current: Number(weeklyProgress.week_habit_completions || 0),
                target: 15,
                reward: 75
            },
            {
                id: 'wc_study',
                title: '14 Hours Deep Study Challenge',
                current: Number(Number(weeklyProgress.week_study_hours || 0).toFixed(1)),
                target: 14,
                reward: 100
            },
            {
                id: 'wc_score',
                title: '3 Days Above 75 Productivity Score',
                current: Number(weeklyProgress.high_score_days || 0),
                target: 3,
                reward: 90
            }
        ];

        const points = Number(user.reward_points || 0);
        const level = Math.floor(points / 150) + 1;
        const nextLevelPoints = level * 150;

        return res.json({
            success: true,
            points,
            level,
            nextLevelPoints,
            currentStreak: Number(user.current_streak || 0),
            longestStreak: Number(user.longest_streak || 0),
            achievements,
            weeklyChallenges
        });
    } catch (err) {
        console.error('getGamification error:', err);
        return res.status(500).json({ success: false, message: 'Failed to load gamification profile.' });
    }
}

async function getNotifications(req, res) {
    try {
        const userId = req.userId;
        await refreshSmartNotifications(userId);
        const [notifications] = await pool.query(
            `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`,
            [userId]
        );
        return res.json({ success: true, notifications });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to load notifications.' });
    }
}

async function markNotificationRead(req, res) {
    try {
        if (req.params.id === 'all') {
            await pool.query(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`, [req.userId]);
        } else {
            await pool.query(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [Number(req.params.id), req.userId]);
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Failed to update notification.' });
    }
}

module.exports = {
    getAnalyticsData,
    getGamification,
    getNotifications,
    markNotificationRead
};
