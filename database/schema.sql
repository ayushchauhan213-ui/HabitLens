-- HabitLens Complete MySQL Schema & Seed Data
CREATE DATABASE IF NOT EXISTS habitlens_advanced_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE habitlens_advanced_db;

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(180) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    reward_points INT NOT NULL DEFAULT 0,
    current_streak INT NOT NULL DEFAULT 0,
    longest_streak INT NOT NULL DEFAULT 0,
    theme_preference ENUM('dark', 'light') NOT NULL DEFAULT 'dark',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_email (email)
) ENGINE=InnoDB;

-- 2. Habits Table
CREATE TABLE IF NOT EXISTS habits (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(150) NOT NULL,
    category ENUM('study', 'health', 'fitness', 'reading', 'mindfulness', 'digital_detox', 'other') NOT NULL DEFAULT 'other',
    target_frequency ENUM('daily', 'weekdays', 'weekends') NOT NULL DEFAULT 'daily',
    points_reward INT NOT NULL DEFAULT 15,
    color_hex VARCHAR(16) NOT NULL DEFAULT '#6366f1',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_habits_user (user_id, is_active)
) ENGINE=InnoDB;

-- 3. Habit Records (Daily Habit Completion + Core Daily Metrics)
CREATE TABLE IF NOT EXISTS habit_records (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    habit_id INT NOT NULL,
    record_date DATE NOT NULL,
    completed TINYINT(1) NOT NULL DEFAULT 0,
    notes VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_habit_date (user_id, habit_id, record_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
    INDEX idx_habit_records_user_date (user_id, record_date)
) ENGINE=InnoDB;

-- 4. Daily Metrics & Productivity Logs (Study, Sleep, Workout, Reading, Screen Time, Score)
CREATE TABLE IF NOT EXISTS daily_metrics (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    log_date DATE NOT NULL,
    study_hours DECIMAL(4,2) NOT NULL DEFAULT 0.00,
    sleep_hours DECIMAL(4,2) NOT NULL DEFAULT 0.00,
    workout_minutes INT NOT NULL DEFAULT 0,
    reading_minutes INT NOT NULL DEFAULT 0,
    screen_time_hours DECIMAL(4,2) NOT NULL DEFAULT 0.00,
    habits_completed_count INT NOT NULL DEFAULT 0,
    habits_total_count INT NOT NULL DEFAULT 0,
    productivity_score INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_metric_date (user_id, log_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_daily_metrics_user_date (user_id, log_date)
) ENGINE=InnoDB;

-- 5. Journal Entries Table
CREATE TABLE IF NOT EXISTS journal_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    entry_date DATE NOT NULL,
    mood ENUM('energized', 'focused', 'neutral', 'tired', 'stressed') NOT NULL DEFAULT 'neutral',
    title VARCHAR(180) NOT NULL,
    content TEXT NOT NULL,
    tags VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_journal_user_date (user_id, entry_date)
) ENGINE=InnoDB;

-- 6. Goals Table
CREATE TABLE IF NOT EXISTS goals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(180) NOT NULL,
    description TEXT DEFAULT NULL,
    goal_type ENUM('daily', 'weekly', 'monthly') NOT NULL DEFAULT 'weekly',
    metric_key ENUM('study_hours', 'sleep_hours', 'workout_minutes', 'reading_minutes', 'screen_time_max', 'habit_completions', 'custom') NOT NULL DEFAULT 'custom',
    target_value DECIMAL(8,2) NOT NULL DEFAULT 1.00,
    current_value DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    deadline DATE DEFAULT NULL,
    status ENUM('active', 'completed', 'missed') NOT NULL DEFAULT 'active',
    is_ai_recommended TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_goals_user_status (user_id, status, deadline)
) ENGINE=InnoDB;

-- 7. Achievements Catalog Table
CREATE TABLE IF NOT EXISTS achievements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE,
    title VARCHAR(120) NOT NULL,
    description VARCHAR(255) NOT NULL,
    icon VARCHAR(32) NOT NULL DEFAULT 'trophy',
    points_bonus INT NOT NULL DEFAULT 50,
    criteria_type ENUM('streak', 'completions', 'score', 'points', 'goals') NOT NULL,
    criteria_value INT NOT NULL
) ENGINE=InnoDB;

-- 8. User Achievements Unlock History Table
CREATE TABLE IF NOT EXISTS user_achievements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    achievement_id INT NOT NULL,
    unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_achievement (user_id, achievement_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE,
    INDEX idx_user_achievements_user (user_id)
) ENGINE=InnoDB;

-- 9. Notifications Table
CREATE TABLE IF NOT EXISTS notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    type ENUM('habit_reminder', 'incomplete_alert', 'goal_deadline', 'streak_warning', 'weekly_summary') NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    dedupe_key VARCHAR(120) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_notif_dedupe (user_id, dedupe_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_notifications_user_read (user_id, is_read, created_at)
) ENGINE=InnoDB;

-- 10. Productivity Predictions Table (ML History & Forecast)
CREATE TABLE IF NOT EXISTS productivity_predictions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    target_date DATE NOT NULL,
    predicted_score DECIMAL(5,2) NOT NULL,
    actual_score DECIMAL(5,2) DEFAULT NULL,
    model_name VARCHAR(80) NOT NULL DEFAULT 'RidgeRegression',
    training_samples INT NOT NULL DEFAULT 0,
    r2_score DECIMAL(6,4) DEFAULT NULL,
    mae_score DECIMAL(6,4) DEFAULT NULL,
    top_factors JSON DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_pred_date (user_id, target_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_predictions_user_date (user_id, target_date)
) ENGINE=InnoDB;

-- Seed Default Achievement Badges
INSERT IGNORE INTO achievements (code, title, description, icon, points_bonus, criteria_type, criteria_value) VALUES
('FIRST_STEP', 'First Momentum', 'Complete your very first habit check-in.', 'rocket', 25, 'completions', 1),
('STREAK_3', '3-Day Ignition', 'Maintain a 3-day consecutive habit streak.', 'flame', 50, 'streak', 3),
('STREAK_7', 'Weekly Warrior', 'Maintain a 7-day consecutive habit streak.', 'fire', 120, 'streak', 7),
('STREAK_14', 'Fortnight Focus', 'Maintain a 14-day consecutive habit streak.', 'crown', 250, 'streak', 14),
('HABIT_25', 'Consistency Builder', 'Complete 25 total habit check-ins.', 'check-circle', 100, 'completions', 25),
('HABIT_100', 'Centurion', 'Complete 100 total habit check-ins.', 'award', 350, 'completions', 100),
('PEAK_85', 'Peak Performer', 'Achieve a daily productivity score of 85 or higher.', 'zap', 80, 'score', 85),
('GOAL_3', 'Goal Crusher', 'Complete 3 personal productivity goals.', 'target', 100, 'goals', 3),
('POINTS_500', 'Habit Master', 'Accumulate 500 reward points.', 'star', 150, 'points', 500);
