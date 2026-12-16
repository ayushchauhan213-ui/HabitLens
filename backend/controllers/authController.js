const bcrypt = require('bcrypt');
const { pool } = require('../config/db');

async function register(req, res) {
    try {
        const { full_name, email, password } = req.body;
        if (!full_name || !email || !password) {
            return res.status(400).json({ success: false, message: 'Full name, email, and password are required.' });
        }
        if (password.length < 6) {
            return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const [result] = await pool.query(
            'INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)',
            [String(full_name).trim(), normalizedEmail, passwordHash]
        );

        req.session.userId = result.insertId;
        return res.status(201).json({
            success: true,
            message: 'Account created successfully.',
            user: {
                id: result.insertId,
                full_name: String(full_name).trim(),
                email: normalizedEmail,
                reward_points: 0,
                current_streak: 0,
                longest_streak: 0,
                theme_preference: 'dark'
            }
        });
    } catch (err) {
        console.error('Register error:', err);
        return res.status(500).json({ success: false, message: 'Server error during registration.' });
    }
}

async function login(req, res) {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ success: false, message: 'Email and password are required.' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const [rows] = await pool.query(
            'SELECT id, full_name, email, password_hash, reward_points, current_streak, longest_streak, theme_preference FROM users WHERE email = ?',
            [normalizedEmail]
        );
        if (rows.length === 0) {
            return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        }

        const user = rows[0];
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        }

        req.session.userId = user.id;
        return res.json({
            success: true,
            message: 'Logged in successfully.',
            user: {
                id: user.id,
                full_name: user.full_name,
                email: user.email,
                reward_points: user.reward_points,
                current_streak: user.current_streak,
                longest_streak: user.longest_streak,
                theme_preference: user.theme_preference
            }
        });
    } catch (err) {
        console.error('Login error:', err);
        return res.status(500).json({ success: false, message: 'Server error during login.' });
    }
}

function logout(req, res) {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({ success: false, message: 'Could not log out.' });
        }
        res.clearCookie('connect.sid');
        return res.json({ success: true, message: 'Logged out successfully.' });
    });
}

async function getMe(req, res) {
    try {
        if (!req.session || !req.session.userId) {
            return res.status(401).json({ success: false, authenticated: false });
        }
        const [rows] = await pool.query(
            'SELECT id, full_name, email, reward_points, current_streak, longest_streak, theme_preference FROM users WHERE id = ?',
            [req.session.userId]
        );
        if (rows.length === 0) {
            return res.status(401).json({ success: false, authenticated: false });
        }
        return res.json({ success: true, authenticated: true, user: rows[0] });
    } catch (err) {
        console.error('getMe error:', err);
        return res.status(500).json({ success: false, message: 'Server error.' });
    }
}

async function updateTheme(req, res) {
    try {
        const { theme } = req.body;
        if (!['dark', 'light'].includes(theme)) {
            return res.status(400).json({ success: false, message: 'Invalid theme.' });
        }
        await pool.query('UPDATE users SET theme_preference = ? WHERE id = ?', [theme, req.userId]);
        return res.json({ success: true, theme });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Could not update theme.' });
    }
}

module.exports = { register, login, logout, getMe, updateTheme };
