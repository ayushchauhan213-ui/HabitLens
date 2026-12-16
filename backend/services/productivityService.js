const { pool } = require('../config/db');

function todayISO() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function addDaysISO(baseDateStr, deltaDays) {
    const d = new Date(baseDateStr + 'T00:00:00');
    d.setDate(d.getDate() + deltaDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/**
 * Deterministic 0-100 Productivity Score Formula
 * - Study Hours: up to 30 pts (6h = max)
 * - Habit Completion Rate: up to 30 pts
 * - Sleep Quality: up to 15 pts (optimal 7-8.5h)
 * - Workout & Reading: up to 15 pts (workout >=30m -> 8pts, reading >=30m -> 7pts)
 * - Screen Time Discipline: up to 10 pts (<=2h -> 10pts, penalty above 2h)
 */
function calculateProductivityScore({
    study_hours = 0,
    sleep_hours = 0,
    workout_minutes = 0,
    reading_minutes = 0,
    screen_time_hours = 0,
    habits_completed_count = 0,
    habits_total_count = 0
}) {
    const study = Math.max(0, Number(study_hours) || 0);
    const sleep = Math.max(0, Number(sleep_hours) || 0);
    const workout = Math.max(0, Number(workout_minutes) || 0);
    const reading = Math.max(0, Number(reading_minutes) || 0);
    const screen = Math.max(0, Number(screen_time_hours) || 0);
    const done = Math.max(0, Number(habits_completed_count) || 0);
    const total = Math.max(0, Number(habits_total_count) || 0);

    const studyScore = Math.min(30, (study / 6) * 30);
    const habitRatio = total > 0 ? Math.min(1, done / total) : (done > 0 ? 1 : 0);
    const habitScore = habitRatio * 30;

    let sleepScore = 0;
    if (sleep > 0) {
        if (sleep >= 7 && sleep <= 8.5) {
            sleepScore = 15;
        } else if (sleep < 7) {
            sleepScore = Math.max(0, (sleep / 7) * 15);
        } else {
            sleepScore = Math.max(5, 15 - (sleep - 8.5) * 3);
        }
    }

    const workoutScore = Math.min(8, (workout / 30) * 8);
    const readingScore = Math.min(7, (reading / 30) * 7);

    let screenScore = 10;
    if (screen > 2) {
        screenScore = Math.max(0, 10 - (screen - 2) * 2);
    }

    const raw = studyScore + habitScore + sleepScore + workoutScore + readingScore + screenScore;
    return Math.round(Math.min(100, Math.max(0, raw)));
}

/**
 * Recomputes habit counts and daily productivity score for a specific user & date
 */
async function syncDailyMetricForDate(userId, dateStr) {
    const [[habitStats]] = await pool.query(
        `SELECT
            (SELECT COUNT(*) FROM habits WHERE user_id = ? AND is_active = 1) AS active_habits,
            (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND record_date = ? AND completed = 1) AS completed_habits`,
        [userId, userId, dateStr]
    );

    const [[existing]] = await pool.query(
        `SELECT * FROM daily_metrics WHERE user_id = ? AND log_date = ?`,
        [userId, dateStr]
    );

    const totalCount = Number(habitStats.active_habits || 0);
    const completedCount = Number(habitStats.completed_habits || 0);

    const payload = {
        study_hours: existing ? Number(existing.study_hours) : 0,
        sleep_hours: existing ? Number(existing.sleep_hours) : 0,
        workout_minutes: existing ? Number(existing.workout_minutes) : 0,
        reading_minutes: existing ? Number(existing.reading_minutes) : 0,
        screen_time_hours: existing ? Number(existing.screen_time_hours) : 0,
        habits_completed_count: completedCount,
        habits_total_count: totalCount
    };

    const score = calculateProductivityScore(payload);

    await pool.query(
        `INSERT INTO daily_metrics
            (user_id, log_date, study_hours, sleep_hours, workout_minutes, reading_minutes, screen_time_hours, habits_completed_count, habits_total_count, productivity_score)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            habits_completed_count = VALUES(habits_completed_count),
            habits_total_count = VALUES(habits_total_count),
            productivity_score = VALUES(productivity_score)`,
        [
            userId,
            dateStr,
            payload.study_hours,
            payload.sleep_hours,
            payload.workout_minutes,
            payload.reading_minutes,
            payload.screen_time_hours,
            completedCount,
            totalCount,
            score
        ]
    );

    // Also update actual_score in productivity_predictions if a forecast existed for this date
    await pool.query(
        `UPDATE productivity_predictions SET actual_score = ? WHERE user_id = ? AND target_date = ?`,
        [score, userId, dateStr]
    );

    return score;
}

/**
 * Computes user's current streak and longest streak from completed habit_records
 */
async function recomputeUserStreaks(userId) {
    const [rows] = await pool.query(
        `SELECT DISTINCT record_date
         FROM habit_records
         WHERE user_id = ? AND completed = 1
         ORDER BY record_date ASC`,
        [userId]
    );

    if (!rows.length) {
        await pool.query(`UPDATE users SET current_streak = 0, longest_streak = 0 WHERE id = ?`, [userId]);
        return { currentStreak: 0, longestStreak: 0 };
    }

    const dates = rows.map(r => r.record_date);
    let longest = 1;
    let run = 1;

    for (let i = 1; i < dates.length; i++) {
        const expectedNext = addDaysISO(dates[i - 1], 1);
        if (dates[i] === expectedNext) {
            run += 1;
            if (run > longest) longest = run;
        } else {
            run = 1;
        }
    }

    const today = todayISO();
    const yesterday = addDaysISO(today, -1);
    const lastDate = dates[dates.length - 1];

    let current = 0;
    if (lastDate === today || lastDate === yesterday) {
        current = 1;
        for (let i = dates.length - 1; i > 0; i--) {
            const expectedPrev = addDaysISO(dates[i], -1);
            if (dates[i - 1] === expectedPrev) {
                current += 1;
            } else {
                break;
            }
        }
    }

    await pool.query(
        `UPDATE users SET current_streak = ?, longest_streak = GREATEST(longest_streak, ?) WHERE id = ?`,
        [current, longest, userId]
    );

    const [[userRow]] = await pool.query(`SELECT current_streak, longest_streak FROM users WHERE id = ?`, [userId]);
    return {
        currentStreak: Number(userRow.current_streak),
        longestStreak: Number(userRow.longest_streak)
    };
}

/**
 * Evaluates and unlocks eligible achievements for a user
 */
async function evaluateAchievements(userId) {
    const [[user]] = await pool.query(
        `SELECT reward_points, current_streak, longest_streak FROM users WHERE id = ?`,
        [userId]
    );
    const [[compRow]] = await pool.query(
        `SELECT COUNT(*) AS total_completions FROM habit_records WHERE user_id = ? AND completed = 1`,
        [userId]
    );
    const [[scoreRow]] = await pool.query(
        `SELECT COALESCE(MAX(productivity_score), 0) AS max_score FROM daily_metrics WHERE user_id = ?`,
        [userId]
    );
    const [[goalRow]] = await pool.query(
        `SELECT COUNT(*) AS completed_goals FROM goals WHERE user_id = ? AND status = 'completed'`,
        [userId]
    );

    const [allAchievements] = await pool.query(`SELECT * FROM achievements`);
    const [unlockedRows] = await pool.query(
        `SELECT achievement_id FROM user_achievements WHERE user_id = ?`,
        [userId]
    );
    const unlockedSet = new Set(unlockedRows.map(r => r.achievement_id));

    const newlyUnlocked = [];
    let bonusPoints = 0;

    for (const ach of allAchievements) {
        if (unlockedSet.has(ach.id)) continue;

        let qualified = false;
        if (ach.criteria_type === 'streak' && Number(user.longest_streak) >= ach.criteria_value) qualified = true;
        if (ach.criteria_type === 'completions' && Number(compRow.total_completions) >= ach.criteria_value) qualified = true;
        if (ach.criteria_type === 'score' && Number(scoreRow.max_score) >= ach.criteria_value) qualified = true;
        if (ach.criteria_type === 'goals' && Number(goalRow.completed_goals) >= ach.criteria_value) qualified = true;
        if (ach.criteria_type === 'points' && Number(user.reward_points) >= ach.criteria_value) qualified = true;

        if (qualified) {
            await pool.query(
                `INSERT IGNORE INTO user_achievements (user_id, achievement_id) VALUES (?, ?)`,
                [userId, ach.id]
            );
            bonusPoints += Number(ach.points_bonus || 0);
            newlyUnlocked.push(ach);
        }
    }

    if (bonusPoints > 0) {
        await pool.query(`UPDATE users SET reward_points = reward_points + ? WHERE id = ?`, [bonusPoints, userId]);
    }

    return newlyUnlocked;
}

/**
 * Pearson correlation helper for real behavioral pattern analysis
 */
function pearsonCorrelation(xs, ys) {
    if (xs.length < 3 || xs.length !== ys.length) return null;
    const n = xs.length;
    const meanX = xs.reduce((a, b) => a + b, 0) / n;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (let i = 0; i < n; i++) {
        const dx = xs[i] - meanX;
        const dy = ys[i] - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
    }
    const denom = Math.sqrt(denX * denY);
    if (denom === 0) return 0;
    return Number((num / denom).toFixed(3));
}

/**
 * AI-Based Behavioral Habit Pattern Analyzer (100% grounded in user's MySQL data)
 */
async function analyzeBehaviorPatterns(userId) {
    const [metrics] = await pool.query(
        `SELECT log_date, study_hours, sleep_hours, workout_minutes, reading_minutes, screen_time_hours,
                habits_completed_count, habits_total_count, productivity_score
         FROM daily_metrics
         WHERE user_id = ?
         ORDER BY log_date ASC`,
        [userId]
    );

    const [habits] = await pool.query(
        `SELECT h.id, h.title, h.category,
                COUNT(hr.id) AS logged_days,
                COALESCE(SUM(hr.completed), 0) AS completed_days
         FROM habits h
         LEFT JOIN habit_records hr ON hr.habit_id = h.id AND hr.user_id = h.user_id
         WHERE h.user_id = ? AND h.is_active = 1
         GROUP BY h.id, h.title, h.category`,
        [userId]
    );

    if (metrics.length === 0) {
        return {
            hasEnoughData: false,
            sampleDays: 0,
            mostProductiveDay: null,
            leastProductiveDay: null,
            weekdayBreakdown: [],
            sleepCorrelation: null,
            screenTimeCorrelation: null,
            frequentlyMissedHabits: [],
            positivePatterns: [],
            negativePatterns: [],
            insights: ['Log at least 3 days of metrics and habits to unlock personalized behavioral pattern detection.']
        };
    }

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayBuckets = Array.from({ length: 7 }, (_, idx) => ({
        dayIndex: idx,
        dayName: dayNames[idx],
        totalScore: 0,
        count: 0,
        avgScore: 0
    }));

    for (const row of metrics) {
        const dow = new Date(row.log_date + 'T00:00:00').getDay();
        dayBuckets[dow].totalScore += Number(row.productivity_score);
        dayBuckets[dow].count += 1;
    }

    const activeDayBuckets = dayBuckets
        .filter(b => b.count > 0)
        .map(b => ({ ...b, avgScore: Math.round(b.totalScore / b.count) }));

    const sortedDays = [...activeDayBuckets].sort((a, b) => b.avgScore - a.avgScore);
    const mostProductiveDay = sortedDays[0] || null;
    const leastProductiveDay = sortedDays[sortedDays.length - 1] || null;

    const sleepVals = metrics.map(m => Number(m.sleep_hours));
    const screenVals = metrics.map(m => Number(m.screen_time_hours));
    const scoreVals = metrics.map(m => Number(m.productivity_score));

    const sleepCorrelation = pearsonCorrelation(sleepVals, scoreVals);
    const screenTimeCorrelation = pearsonCorrelation(screenVals, scoreVals);

    const frequentlyMissedHabits = habits
        .map(h => {
            const total = Math.max(metrics.length, Number(h.logged_days || 0));
            const done = Number(h.completed_days || 0);
            const completionRate = total > 0 ? Math.round((done / total) * 100) : 0;
            return {
                id: h.id,
                title: h.title,
                category: h.category,
                completedDays: done,
                missedDays: Math.max(0, total - done),
                completionRate
            };
        })
        .filter(h => h.completionRate < 70)
        .sort((a, b) => a.completionRate - b.completionRate);

    const positivePatterns = [];
    const negativePatterns = [];
    const insights = [];

    if (mostProductiveDay && leastProductiveDay && mostProductiveDay.dayName !== leastProductiveDay.dayName) {
        positivePatterns.push(`${mostProductiveDay.dayName} is your strongest day with an average productivity score of ${mostProductiveDay.avgScore}/100.`);
        negativePatterns.push(`${leastProductiveDay.dayName} shows your lowest average score (${leastProductiveDay.avgScore}/100).`);
        insights.push(`Schedule deep-focus tasks on ${mostProductiveDay.dayName}s and reduce friction on ${leastProductiveDay.dayName}s.`);
    }

    const wellRestedDays = metrics.filter(m => Number(m.sleep_hours) >= 7);
    const lowSleepDays = metrics.filter(m => Number(m.sleep_hours) > 0 && Number(m.sleep_hours) < 6.5);
    if (wellRestedDays.length > 0 && lowSleepDays.length > 0) {
        const avgWell = Math.round(wellRestedDays.reduce((s, m) => s + Number(m.productivity_score), 0) / wellRestedDays.length);
        const avgLow = Math.round(lowSleepDays.reduce((s, m) => s + Number(m.productivity_score), 0) / lowSleepDays.length);
        const diff = avgWell - avgLow;
        if (diff > 0) {
            positivePatterns.push(`Sleeping 7+ hours boosts your average productivity score by +${diff} points (${avgWell} vs ${avgLow}).`);
            insights.push(`Prioritizing at least 7 hours of sleep consistently lifts your output by ~${diff} points.`);
        }
    }

    const highScreenDays = metrics.filter(m => Number(m.screen_time_hours) > 4);
    const lowScreenDays = metrics.filter(m => Number(m.screen_time_hours) <= 3);
    if (highScreenDays.length > 0 && lowScreenDays.length > 0) {
        const avgHighScreen = Math.round(highScreenDays.reduce((s, m) => s + Number(m.productivity_score), 0) / highScreenDays.length);
        const avgLowScreen = Math.round(lowScreenDays.reduce((s, m) => s + Number(m.productivity_score), 0) / lowScreenDays.length);
        if (avgLowScreen > avgHighScreen) {
            negativePatterns.push(`Days with >4h screen time drop your score to ${avgHighScreen}/100 (vs ${avgLowScreen}/100 on <=3h days).`);
            insights.push(`Capping non-essential screen time under 3 hours correlates with +${avgLowScreen - avgHighScreen} higher score.`);
        }
    }

    if (frequentlyMissedHabits.length > 0) {
        const weakest = frequentlyMissedHabits[0];
        negativePatterns.push(`"${weakest.title}" is your most missed habit (${weakest.completionRate}% completion rate).`);
        insights.push(`Break "${weakest.title}" into a smaller 10-minute starter version to rebuild consistency.`);
    }

    const workoutDays = metrics.filter(m => Number(m.workout_minutes) >= 25);
    if (workoutDays.length >= 2) {
        const avgWorkoutScore = Math.round(workoutDays.reduce((s, m) => s + Number(m.productivity_score), 0) / workoutDays.length);
        positivePatterns.push(`Workout days (>=25 mins) average ${avgWorkoutScore}/100 productivity across ${workoutDays.length} sessions.`);
    }

    if (insights.length === 0) {
        insights.push(`You have logged ${metrics.length} day(s) with an average productivity score of ${Math.round(scoreVals.reduce((a, b) => a + b, 0) / scoreVals.length)}/100. Keep logging daily for deeper trend analysis.`);
    }

    return {
        hasEnoughData: metrics.length >= 3,
        sampleDays: metrics.length,
        mostProductiveDay,
        leastProductiveDay,
        weekdayBreakdown: activeDayBuckets,
        sleepCorrelation,
        screenTimeCorrelation,
        frequentlyMissedHabits,
        positivePatterns,
        negativePatterns,
        insights
    };
}

/**
 * Smart Goal Recommendations based on historical user metrics & weak areas
 */
async function generateSmartGoalRecommendations(userId) {
    const [metrics] = await pool.query(
        `SELECT * FROM daily_metrics WHERE user_id = ? ORDER BY log_date DESC LIMIT 14`,
        [userId]
    );
    const patterns = await analyzeBehaviorPatterns(userId);

    if (metrics.length === 0) {
        return [
            {
                title: 'Log 2.5 Hours of Focused Study Daily',
                goal_type: 'daily',
                metric_key: 'study_hours',
                target_value: 2.5,
                reason: 'Starter baseline goal to establish consistent daily focus tracking.'
            },
            {
                title: 'Maintain 7.5 Hours of Sleep',
                goal_type: 'daily',
                metric_key: 'sleep_hours',
                target_value: 7.5,
                reason: 'Healthy sleep foundation directly drives daily cognitive performance.'
            },
            {
                title: 'Complete 30 Minutes of Physical Exercise',
                goal_type: 'daily',
                metric_key: 'workout_minutes',
                target_value: 30,
                reason: 'Regular movement boosts focus and stamina.'
            }
        ];
    }

    const avg = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0) / arr.length;
    const avgStudy = avg(metrics, m => Number(m.study_hours));
    const avgSleep = avg(metrics, m => Number(m.sleep_hours));
    const avgWorkout = avg(metrics, m => Number(m.workout_minutes));
    const avgScreen = avg(metrics, m => Number(m.screen_time_hours));
    const avgReading = avg(metrics, m => Number(m.reading_minutes));

    const recs = [];

    // Stretch study goal by +20% (realistic progressive overload)
    const targetStudy = Number(Math.min(8, Math.max(1.5, avgStudy * 1.2)).toFixed(1));
    recs.push({
        title: `Reach ${targetStudy}h Daily Deep Study`,
        goal_type: 'daily',
        metric_key: 'study_hours',
        target_value: targetStudy,
        reason: `Your recent average is ${avgStudy.toFixed(1)}h/day. A +20% step-up builds momentum without burnout.`
    });

    if (avgSleep < 7.2) {
        recs.push({
            title: 'Hit 7.5h Sleep Recovery Target',
            goal_type: 'daily',
            metric_key: 'sleep_hours',
            target_value: 7.5,
            reason: `Your recent sleep average is ${avgSleep.toFixed(1)}h, below the optimal 7–8.5h productivity zone.`
        });
    }

    if (avgScreen > 3.5) {
        const targetScreen = Number(Math.max(2, avgScreen - 1).toFixed(1));
        recs.push({
            title: `Cap Screen Time Under ${targetScreen}h/day`,
            goal_type: 'daily',
            metric_key: 'screen_time_max',
            target_value: targetScreen,
            reason: `Your screen time averaged ${avgScreen.toFixed(1)}h/day recently. Trimming 1 hour frees high-focus bandwidth.`
        });
    }

    if (avgWorkout < 25) {
        recs.push({
            title: 'Complete 150 Mins Weekly Workout',
            goal_type: 'weekly',
            metric_key: 'workout_minutes',
            target_value: 150,
            reason: `Your daily workout average is ${Math.round(avgWorkout)} mins. Aiming for 5x30 min sessions stabilizes energy.`
        });
    }

    if (avgReading < 20) {
        recs.push({
            title: 'Read 25 Minutes Daily',
            goal_type: 'daily',
            metric_key: 'reading_minutes',
            target_value: 25,
            reason: `You averaged ${Math.round(avgReading)} mins of reading. 25 mins/day compounds technical & conceptual retention.`
        });
    }

    if (patterns.frequentlyMissedHabits && patterns.frequentlyMissedHabits.length > 0) {
        const weakest = patterns.frequentlyMissedHabits[0];
        recs.push({
            title: `Complete "${weakest.title}" 5 Days This Week`,
            goal_type: 'weekly',
            metric_key: 'habit_completions',
            target_value: 5,
            reason: `"${weakest.title}" is currently at ${weakest.completionRate}% completion—your highest-leverage weak area.`
        });
    }

    return recs.slice(0, 5);
}

/**
 * Generates context-aware smart notifications for the authenticated user
 */
async function refreshSmartNotifications(userId) {
    const today = todayISO();

    // 1. Incomplete habits alert for today
    const [[todayCounts]] = await pool.query(
        `SELECT
            (SELECT COUNT(*) FROM habits WHERE user_id = ? AND is_active = 1) AS total_habits,
            (SELECT COUNT(*) FROM habit_records WHERE user_id = ? AND record_date = ? AND completed = 1) AS done_habits`,
        [userId, userId, today]
    );

    const totalHabits = Number(todayCounts.total_habits || 0);
    const doneHabits = Number(todayCounts.done_habits || 0);
    const remaining = totalHabits - doneHabits;

    if (totalHabits > 0 && remaining > 0) {
        await pool.query(
            `INSERT INTO notifications (user_id, type, title, message, dedupe_key)
             VALUES (?, 'incomplete_alert', ?, ?, ?)
             ON DUPLICATE KEY UPDATE message = VALUES(message)`,
            [
                userId,
                `${remaining} Habit(s) Remaining Today`,
                `You have completed ${doneHabits} of ${totalHabits} active habits today. Complete the rest to protect your streak!`,
                `incomplete_${today}`
            ]
        );
    }

    // 2. Streak warning if user has an active streak > 0 and 0 completions today
    const [[user]] = await pool.query(`SELECT current_streak FROM users WHERE id = ?`, [userId]);
    if (user && Number(user.current_streak) > 0 && doneHabits === 0 && totalHabits > 0) {
        await pool.query(
            `INSERT IGNORE INTO notifications (user_id, type, title, message, dedupe_key)
             VALUES (?, 'streak_warning', ?, ?, ?)`,
            [
                userId,
                `Protect Your ${user.current_streak}-Day Streak!`,
                `You haven't checked off any habit yet today. Complete at least one habit before midnight to keep your ${user.current_streak}-day streak alive.`,
                `streak_warn_${today}`
            ]
        );
    }

    // 3. Goal deadline reminders (goals due within next 2 days)
    const twoDaysAhead = addDaysISO(today, 2);
    const [dueGoals] = await pool.query(
        `SELECT id, title, deadline FROM goals
         WHERE user_id = ? AND status = 'active' AND deadline IS NOT NULL AND deadline BETWEEN ? AND ?`,
        [userId, today, twoDaysAhead]
    );
    for (const g of dueGoals) {
        await pool.query(
            `INSERT IGNORE INTO notifications (user_id, type, title, message, dedupe_key)
             VALUES (?, 'goal_deadline', ?, ?, ?)`,
            [
                userId,
                `Goal Deadline Approaching: ${g.title}`,
                `Your goal "${g.title}" is due on ${g.deadline}. Update your progress to stay on track.`,
                `goal_due_${g.id}_${today}`
            ]
        );
    }

    // 4. Weekly productivity summary notification
    const sevenDaysAgo = addDaysISO(today, -6);
    const [[weekSummary]] = await pool.query(
        `SELECT COUNT(*) AS days_logged, COALESCE(ROUND(AVG(productivity_score)), 0) AS avg_score
         FROM daily_metrics
         WHERE user_id = ? AND log_date BETWEEN ? AND ?`,
        [userId, sevenDaysAgo, today]
    );
    if (Number(weekSummary.days_logged) > 0) {
        await pool.query(
            `INSERT INTO notifications (user_id, type, title, message, dedupe_key)
             VALUES (?, 'weekly_summary', ?, ?, ?)
             ON DUPLICATE KEY UPDATE message = VALUES(message)`,
            [
                userId,
                'Weekly Productivity Summary',
                `Across ${weekSummary.days_logged} logged day(s) in the last 7 days, your average productivity score is ${weekSummary.avg_score}/100.`,
                `weekly_sum_${sevenDaysAgo}`
            ]
        );
    }
}

module.exports = {
    todayISO,
    addDaysISO,
    calculateProductivityScore,
    syncDailyMetricForDate,
    recomputeUserStreaks,
    evaluateAchievements,
    analyzeBehaviorPatterns,
    generateSmartGoalRecommendations,
    refreshSmartNotifications
};
