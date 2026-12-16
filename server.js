require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const { testConnection } = require('./backend/config/db');
const apiRoutes = require('./backend/routes/apiRoutes');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(
    session({
        name: 'habitlens.sid',
        secret: process.env.SESSION_SECRET || 'habitlens_secret_123',
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
        }
    })
);

// Static frontend assets
app.use(express.static(path.join(__dirname, 'public')));

// REST API routes
app.use('/api', apiRoutes);

// Health endpoint
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'HabitLens Backend' });
});

// SPA fallback to index.html
app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startServer() {
    try {
        await testConnection();
        console.log('MySQL connection verified successfully.');
    } catch (err) {
        console.warn('Warning: Could not verify MySQL connection at startup:', err.message);
        console.warn('Ensure MySQL is running and .env DB credentials match before making API requests.');
    }

    app.listen(PORT, () => {
        console.log(`HabitLens server running at http://localhost:${PORT}`);
    });
}

startServer();
