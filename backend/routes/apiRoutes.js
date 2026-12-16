const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/authMiddleware');

const authCtrl = require('../controllers/authController');
const dashCtrl = require('../controllers/dashboardController');
const habitCtrl = require('../controllers/habitController');
const jgCtrl = require('../controllers/journalGoalController');
const analyticsCtrl = require('../controllers/analyticsController');
const aiMlCtrl = require('../controllers/aiMlController');

// Public Auth Routes
router.post('/auth/register', authCtrl.register);
router.post('/auth/login', authCtrl.login);
router.post('/auth/logout', authCtrl.logout);
router.get('/auth/me', authCtrl.getMe);

// Protected Routes (Authenticated User Isolation Enforced)
router.patch('/user/theme', requireAuth, authCtrl.updateTheme);

// Dashboard & Daily Metrics
router.get('/dashboard', requireAuth, dashCtrl.getDashboardOverview);
router.post('/metrics', requireAuth, dashCtrl.upsertDailyMetrics);

// Habits & Calendar/Heatmap
router.get('/habits', requireAuth, habitCtrl.getHabits);
router.post('/habits', requireAuth, habitCtrl.createHabit);
router.put('/habits/:id', requireAuth, habitCtrl.updateHabit);
router.delete('/habits/:id', requireAuth, habitCtrl.deleteHabit);
router.post('/habits/:id/toggle', requireAuth, habitCtrl.toggleHabitCheckin);
router.get('/habits/heatmap', requireAuth, habitCtrl.getHabitCalendarAndHeatmap);

// Journal
router.get('/journals', requireAuth, jgCtrl.getJournals);
router.post('/journals', requireAuth, jgCtrl.createJournal);
router.delete('/journals/:id', requireAuth, jgCtrl.deleteJournal);

// Goals & Smart Recommendations
router.get('/goals', requireAuth, jgCtrl.getGoals);
router.post('/goals', requireAuth, jgCtrl.createGoal);
router.patch('/goals/:id/progress', requireAuth, jgCtrl.updateGoalProgress);
router.delete('/goals/:id', requireAuth, jgCtrl.deleteGoal);

// Analytics, Behavior Pattern Analyzer, Gamification, Notifications
router.get('/analytics', requireAuth, analyticsCtrl.getAnalyticsData);
router.get('/gamification', requireAuth, analyticsCtrl.getGamification);
router.get('/notifications', requireAuth, analyticsCtrl.getNotifications);
router.patch('/notifications/:id/read', requireAuth, analyticsCtrl.markNotificationRead);

// Machine Learning (Python Scikit-learn) & Gemini AI Assistant
router.post('/ml/predict', requireAuth, aiMlCtrl.runProductivityPrediction);
router.post('/ai/assistant', requireAuth, aiMlCtrl.askGeminiAssistant);

module.exports = router;
