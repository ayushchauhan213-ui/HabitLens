    const { pool } = require('../config/db');
    const { todayISO, addDaysISO, analyzeBehaviorPatterns } = require('../services/productivityService');

    /**
     * Bridges Node.js to the Python Scikit-learn ML service (ml-service/app.py)
     */
    async function runProductivityPrediction(req, res) {
        try {
            const userId = req.userId;
            const [records] = await pool.query(
                `SELECT log_date, study_hours, sleep_hours, workout_minutes, reading_minutes,
                        screen_time_hours, habits_completed_count, habits_total_count, productivity_score
                 FROM daily_metrics
                 WHERE user_id = ?
                 ORDER BY log_date ASC`,
                [userId]
            );

            const mlUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:5001';
            let mlResponse;
            try {
                const resp = await fetch(`${mlUrl}/predict`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        user_id: userId,
                        records
                    })
                });
                mlResponse = await resp.json();
            } catch (fetchErr) {
                return res.status(503).json({
                    success: false,
                    serviceUnavailable: true,
                    message: 'Python ML service is not reachable at ' + mlUrl + '. Start it with: python ml-service/app.py'
                });
            }

            if (!mlResponse.success) {
                return res.status(400).json(mlResponse);
            }

            if (mlResponse.sufficient_data && Array.isArray(mlResponse.forecasts)) {
                for (const item of mlResponse.forecasts) {
                    await pool.query(
                        `INSERT INTO productivity_predictions
                            (user_id, target_date, predicted_score, model_name, training_samples, r2_score, mae_score, top_factors)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                         ON DUPLICATE KEY UPDATE
                            predicted_score = VALUES(predicted_score),
                            model_name = VALUES(model_name),
                            training_samples = VALUES(training_samples),
                            r2_score = VALUES(r2_score),
                            mae_score = VALUES(mae_score),
                            top_factors = VALUES(top_factors)`,
                        [
                            userId,
                            item.target_date,
                            item.predicted_score,
                            mlResponse.model_info.algorithm,
                            mlResponse.model_info.training_samples,
                            mlResponse.model_info.r2_score,
                            mlResponse.model_info.mae_score,
                            JSON.stringify(mlResponse.feature_importance || [])
                        ]
                    );
                }
            }

            const [history] = await pool.query(
                `SELECT target_date, predicted_score, actual_score, model_name, training_samples, r2_score, mae_score
                 FROM productivity_predictions
                 WHERE user_id = ?
                 ORDER BY target_date ASC`,
                [userId]
            );

            return res.json({
                ...mlResponse,
                predictionHistory: history
            });
        } catch (err) {
            console.error('runProductivityPrediction error:', err);
            return res.status(500).json({ success: false, message: 'Failed to run ML prediction.' });
        }
    }

    /**
     * Gemini AI Productivity Assistant with strict authenticated user data isolation
     */
    async function askGeminiAssistant(req, res) {
        try {
            const userId = req.userId;
            const question = String(req.body.question || '').trim();
            if (!question) {
                return res.status(400).json({ success: false, message: 'Please enter a question.' });
            }

            const apiKey = process.env.GEMINI_API_KEY;
            if (!apiKey || apiKey === 'your_gemini_api_key_here') {
                return res.status(400).json({
                    success: false,
                    missingApiKey: true,
                    message: 'GEMINI_API_KEY is not configured in .env. Add your Gemini API key to .env and restart the server.'
                });
            }

            const today = todayISO();
            const twoWeeksAgo = addDaysISO(today, -13);

            // Fetch ONLY authenticated userId's data
            const [[user]] = await pool.query(
                `SELECT full_name, reward_points, current_streak, longest_streak FROM users WHERE id = ?`,
                [userId]
            );
            const [recentMetrics] = await pool.query(
                `SELECT log_date, study_hours, sleep_hours, workout_minutes, reading_minutes, screen_time_hours,
                        habits_completed_count, habits_total_count, productivity_score
                 FROM daily_metrics
                 WHERE user_id = ? AND log_date BETWEEN ? AND ?
                 ORDER BY log_date DESC`,
                [userId, twoWeeksAgo, today]
            );
            const [activeHabits] = await pool.query(
                `SELECT title, category, target_frequency FROM habits WHERE user_id = ? AND is_active = 1`,
                [userId]
            );
            const [activeGoals] = await pool.query(
                `SELECT title, goal_type, target_value, current_value, deadline, status FROM goals WHERE user_id = ?`,
                [userId]
            );
            const patterns = await analyzeBehaviorPatterns(userId);

            const contextPayload = {
                user_first_name: user.full_name.split(' ')[0],
                streaks: { current: user.current_streak, longest: user.longest_streak },
                reward_points: user.reward_points,
                active_habits: activeHabits,
                goals: activeGoals,
                last_14_days_metrics: recentMetrics,
                detected_patterns: {
                    most_productive_day: patterns.mostProductiveDay,
                    least_productive_day: patterns.leastProductiveDay,
                    frequently_missed_habits: patterns.frequentlyMissedHabits,
                    sleep_correlation: patterns.sleepCorrelation,
                    screen_time_correlation: patterns.screenTimeCorrelation,
                    positive_patterns: patterns.positivePatterns,
                    negative_patterns: patterns.negativePatterns
                }
            };

            const systemPrompt = [
                'You are HabitLens AI, an insightful personal productivity coach.',
                'Answer strictly using the authenticated user context provided below.',
                'Be specific, reference their actual numbers, missed habits, sleep/screen correlations, and streaks.',
                'If the user has very little logged data yet, state that clearly and give practical starter advice without fabricating stats.',
                'Keep responses concise, structured with clear bullet points, and actionable.'
            ].join(' ');

            const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;

            const geminiResp = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemInstruction: {
                        parts: [{ text: systemPrompt }]
                    },
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                {
                                    text: `AUTHENTICATED USER PRODUCTIVITY DATA:
${JSON.stringify(contextPayload, null, 2)}

USER QUESTION: ${question}`
                                }
                            ]
                        }
                    ],
                    generationConfig: {
                        temperature: 0.4,
                        maxOutputTokens: 700
                    }
                })
            });

            const geminiData = await geminiResp.json();
            if (!geminiResp.ok) {
                const errMsg = geminiData?.error?.message || 'Gemini API returned an error.';
                return res.status(502).json({ success: false, message: errMsg });
            }

            const replyText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text
                || 'No response generated by Gemini.';

            return res.json({
                success: true,
                answer: replyText,
                model: modelName
            });
        } catch (err) {
            console.error('askGeminiAssistant error:', err);
            return res.status(500).json({ success: false, message: 'Failed to communicate with Gemini AI.' });
        }
    }

    module.exports = { runProductivityPrediction, askGeminiAssistant };
