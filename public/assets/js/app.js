const state = {
    user: null,
    today: new Date().toISOString().slice(0, 10),
    charts: {}
};

const VIEW_META = {
    dashboard: ['Executive Dashboard', 'Real-time productivity metrics, habits, and streak intelligence'],
    habits: ['Habits & Activity Heatmap', 'Daily check-ins, streak tracking, and 365-day consistency'],
    analytics: ['Behavior Pattern Analyzer & Analytics', 'Statistical correlations and multi-variable Chart.js insights'],
    'ml-predict': ['Scikit-learn Productivity Forecasting', 'Ridge regression predictions vs. actual historical scores'],
    goals: ['Smart Goals & Recommendations', 'Data-driven daily, weekly, and monthly milestones'],
    journal: ['Daily Reflection Journal', 'Track mood, focus reflections, and earn daily bonus points'],
    gamification: ['Gamification, Streaks & Badges', 'Reward points, levels, weekly challenges, and achievement history'],
    'ai-assistant': ['Gemini AI Productivity Coach', 'Personalized Q&A grounded strictly in your HabitLens data']
};

function showToast(message, isError = false) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3800);
}

async function apiFetch(url, options = {}) {
    const resp = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options
    });
    const data = await resp.json();
    if (!resp.ok) {
        throw new Error(data.message || 'Request failed');
    }
    return data;
}

function applyTheme(theme) {
    const safeTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', safeTheme);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) btn.textContent = safeTheme === 'dark' ? 'Light Mode' : 'Dark Mode';
}

function destroyChart(key) {
    if (state.charts[key]) {
        state.charts[key].destroy();
        delete state.charts[key];
    }
}

// --- AUTH FLOW ---
function initAuthHandlers() {
    document.querySelectorAll('.auth-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const mode = tab.dataset.authTab;
            document.getElementById('login-form').classList.toggle('hidden', mode !== 'login');
            document.getElementById('register-form').classList.toggle('hidden', mode !== 'register');
        });
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const email = document.getElementById('login-email').value;
            const password = document.getElementById('login-password').value;
            const res = await apiFetch('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email, password })
            });
            state.user = res.user;
            enterApp();
            showToast('Welcome back, ' + res.user.full_name + '!');
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const full_name = document.getElementById('reg-name').value;
            const email = document.getElementById('reg-email').value;
            const password = document.getElementById('reg-password').value;
            const res = await apiFetch('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({ full_name, email, password })
            });
            state.user = res.user;
            enterApp();
            showToast('Account created! Welcome to HabitLens.');
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' });
        state.user = null;
        document.getElementById('app-shell').classList.add('hidden');
        document.getElementById('auth-screen').classList.remove('hidden');
        showToast('Logged out.');
    });
}

function enterApp() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    applyTheme(state.user.theme_preference || 'dark');

    document.getElementById('metric-date').value = state.today;
    document.getElementById('habit-filter-date').value = state.today;
    document.getElementById('journal-date').value = state.today;

    updateSidebarUser(state.user);
    switchView('dashboard');
}

function updateSidebarUser(user) {
    document.getElementById('sidebar-user-name').textContent = user.full_name;
    document.getElementById('user-avatar').textContent = (user.full_name || 'U')[0].toUpperCase();
    document.getElementById('sidebar-user-points').textContent = `${user.reward_points || 0} pts • ${user.current_streak || 0}d streak`;
}

// --- NAVIGATION ---
function switchView(viewName) {
    document.querySelectorAll('.nav-item').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view-section').forEach((sec) => {
        sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });

    const [title, subtitle] = VIEW_META[viewName] || ['HabitLens', ''];
    document.getElementById('page-title').textContent = title;
    document.getElementById('page-subtitle').textContent = subtitle;
    document.getElementById('sidebar').classList.remove('open');

    if (viewName === 'dashboard') loadDashboard();
    if (viewName === 'habits') loadHabitsAndHeatmap();
    if (viewName === 'analytics') loadAnalytics();
    if (viewName === 'goals') loadGoals();
    if (viewName === 'journal') loadJournals();
    if (viewName === 'gamification') loadGamification();
}

// --- DASHBOARD ---
async function loadDashboard() {
    try {
        const data = await apiFetch('/api/dashboard');
        state.today = data.today;
        state.user = data.user;
        updateSidebarUser(data.user);

        document.getElementById('kpi-today-score').textContent = data.todayMetrics.productivity_score || 0;
        document.getElementById('kpi-weekly-avg').textContent = `7-day avg: ${data.weeklySummary.avg_score || 0}/100`;
        document.getElementById('kpi-streak').textContent = `${data.user.current_streak || 0}d`;
        document.getElementById('kpi-longest-streak').textContent = `/ ${data.user.longest_streak || 0}d best`;
        document.getElementById('kpi-habits-today').textContent = `${data.habitStats.completed_today}/${data.habitStats.active_habits}`;
        document.getElementById('kpi-habits-total').textContent = `${data.habitStats.total_completed_all_time} all-time check-ins`;
        document.getElementById('kpi-goal-pct').textContent = `${data.goalStats.avg_completion_pct || 0}%`;
        document.getElementById('kpi-goal-count').textContent = `${data.goalStats.completed_goals}/${data.goalStats.total_goals} goals achieved`;

        // Populate form with today's values
        document.getElementById('metric-study').value = data.todayMetrics.study_hours || '';
        document.getElementById('metric-sleep').value = data.todayMetrics.sleep_hours || '';
        document.getElementById('metric-workout').value = data.todayMetrics.workout_minutes || '';
        document.getElementById('metric-reading').value = data.todayMetrics.reading_minutes || '';
        document.getElementById('metric-screen').value = data.todayMetrics.screen_time_hours || '';

        document.getElementById('sum-week-study').textContent = `${Number(data.weeklySummary.total_study || 0).toFixed(1)} hrs`;
        document.getElementById('sum-week-sleep').textContent = `${Number(data.weeklySummary.avg_sleep || 0).toFixed(1)} hrs`;
        document.getElementById('sum-week-screen').textContent = `${Number(data.weeklySummary.avg_screen || 0).toFixed(1)} hrs`;
        document.getElementById('sum-month-score').textContent = `${data.monthlySummary.avg_score || 0}/100`;

        const badge = document.getElementById('notif-badge');
        if (data.unreadNotifications > 0) {
            badge.textContent = data.unreadNotifications;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }

        const activityList = document.getElementById('recent-activity-list');
        activityList.innerHTML = '';
        const combined = [
            ...data.recentActivity.habits.map(h => ({
                label: `Completed "${h.title}" (+${h.points_reward} pts)`,
                date: h.record_date
            })),
            ...data.recentActivity.journals.map(j => ({
                label: `Journal (${j.mood}): ${j.title}`,
                date: j.entry_date
            }))
        ].slice(0, 6);

        if (combined.length === 0) {
            activityList.innerHTML = '<li class="muted">No recent activity yet. Log metrics or check off a habit to begin!</li>';
        } else {
            combined.forEach((item) => {
                const li = document.createElement('li');
                li.innerHTML = `<span>${escapeHtml(item.label)}</span><span class="muted">${item.date}</span>`;
                activityList.appendChild(li);
            });
        }
    } catch (err) {
        showToast(err.message, true);
    }
}

// --- HABITS & HEATMAP ---
async function loadHabitsAndHeatmap() {
    try {
        const selectedDate = document.getElementById('habit-filter-date').value || state.today;
        const [habitRes, heatRes] = await Promise.all([
            apiFetch(`/api/habits?date=${encodeURIComponent(selectedDate)}`),
            apiFetch('/api/habits/heatmap')
        ]);

        const container = document.getElementById('habits-list');
        container.innerHTML = '';

        if (habitRes.habits.length === 0) {
            container.innerHTML = '<p class="muted">No habits yet. Create your first daily habit above.</p>';
        } else {
            habitRes.habits.forEach((h) => {
                const card = document.createElement('div');
                card.className = 'habit-item';
                card.innerHTML = `
                    <div class="habit-top">
                        <div class="habit-title-row">
                            <span class="color-dot" style="background:${h.color_hex}"></span>
                            <strong>${escapeHtml(h.title)}</strong>
                        </div>
                        <span class="pill">+${h.points_reward} pts</span>
                    </div>
                    <div class="habit-meta">
                        <span>Category: ${escapeHtml(h.category)}</span>
                        <span>Streak: ${h.habitStreak}d</span>
                        <span>30d Rate: ${h.completionPercentage30d}%</span>
                        <span>Missed (30d): ${h.missedDays30d}d</span>
                    </div>
                    <div class="habit-actions">
                        <button class="btn btn-sm ${h.completedToday ? 'btn-secondary' : 'btn-primary'}" data-toggle-habit="${h.id}">
                            ${h.completedToday ? 'Completed ✓' : 'Mark Complete'}
                        </button>
                        <button class="btn btn-sm btn-ghost" data-edit-habit='${JSON.stringify(h).replace(/'/g, "&apos;")}'>Edit</button>
                        <button class="btn btn-sm btn-danger" data-delete-habit="${h.id}">Delete</button>
                    </div>
                `;
                container.appendChild(card);
            });
        }

        renderHeatmap(heatRes.startDate, heatRes.endDate, heatRes.completionsByDate);
    } catch (err) {
        showToast(err.message, true);
    }
}

function renderHeatmap(startDateStr, endDateStr, completionsByDate) {
    const wrapper = document.getElementById('heatmap-container');
    wrapper.innerHTML = '';
    const countMap = new Map(completionsByDate.map(r => [r.record_date, Number(r.completed_count)]));

    const grid = document.createElement('div');
    grid.className = 'heatmap-grid';

    const start = new Date(startDateStr + 'T00:00:00');
    const end = new Date(endDateStr + 'T00:00:00');

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const iso = d.toISOString().slice(0, 10);
        const count = countMap.get(iso) || 0;
        const cell = document.createElement('div');
        let level = '';
        if (count === 1) level = ' heat-1';
        else if (count === 2) level = ' heat-2';
        else if (count === 3) level = ' heat-3';
        else if (count >= 4) level = ' heat-4';

        cell.className = 'heat-cell' + level;
        cell.title = `${iso}: ${count} habit(s) completed`;
        grid.appendChild(cell);
    }
    wrapper.appendChild(grid);
}

// --- ANALYTICS & PATTERN ANALYZER ---
async function loadAnalytics() {
    try {
        const data = await apiFetch('/api/analytics');
        const p = data.patterns;

        document.getElementById('pattern-sample-badge').textContent = `${p.sampleDays} days analyzed`;

        const summaryCards = document.getElementById('pattern-summary-cards');
        summaryCards.innerHTML = `
            <div class="mini-stat">
                <span class="muted">Most Productive Day</span>
                <strong>${p.mostProductiveDay ? `${p.mostProductiveDay.dayName} (${p.mostProductiveDay.avgScore}/100)` : 'N/A'}</strong>
            </div>
            <div class="mini-stat">
                <span class="muted">Least Productive Day</span>
                <strong>${p.leastProductiveDay ? `${p.leastProductiveDay.dayName} (${p.leastProductiveDay.avgScore}/100)` : 'N/A'}</strong>
            </div>
            <div class="mini-stat">
                <span class="muted">Sleep vs. Score Correlation (r)</span>
                <strong>${p.sleepCorrelation !== null ? p.sleepCorrelation : 'Need >=3 days'}</strong>
            </div>
            <div class="mini-stat">
                <span class="muted">Screen Time vs. Score (r)</span>
                <strong>${p.screenTimeCorrelation !== null ? p.screenTimeCorrelation : 'Need >=3 days'}</strong>
            </div>
        `;

        const findingsEl = document.getElementById('pattern-findings-list');
        const combinedPatterns = [...(p.positivePatterns || []), ...(p.negativePatterns || [])];
        findingsEl.innerHTML = combinedPatterns.length
            ? combinedPatterns.map(item => `<li>${escapeHtml(item)}</li>`).join('')
            : '<li class="muted">Log at least 3 days of metrics to detect behavioral correlations.</li>';

        const insightsEl = document.getElementById('pattern-insights-list');
        insightsEl.innerHTML = (p.insights || []).map(item => `<li>${escapeHtml(item)}</li>`).join('');

        renderAnalyticsCharts(data);
    } catch (err) {
        showToast(err.message, true);
    }
}

function renderAnalyticsCharts(data) {
    const labels = data.dailySeries.map(d => d.log_date);
    const scores = data.dailySeries.map(d => Number(d.productivity_score));

    destroyChart('weekly');
    state.charts.weekly = new Chart(document.getElementById('chart-weekly-productivity'), {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Productivity Score',
                data: scores,
                borderColor: '#6366f1',
                backgroundColor: 'rgba(99, 102, 241, 0.18)',
                fill: true,
                tension: 0.35
            }]
        },
        options: { responsive: true, scales: { y: { min: 0, max: 100 } } }
    });

    destroyChart('monthly');
    state.charts.monthly = new Chart(document.getElementById('chart-monthly-comparison'), {
        type: 'bar',
        data: {
            labels: data.monthlyTrend.map(m => m.month_key),
            datasets: [{
                label: 'Avg Monthly Score',
                data: data.monthlyTrend.map(m => Number(m.avg_score)),
                backgroundColor: '#10b981',
                borderRadius: 8
            }]
        },
        options: { responsive: true, scales: { y: { min: 0, max: 100 } } }
    });

    destroyChart('habitBreakdown');
    state.charts.habitBreakdown = new Chart(document.getElementById('chart-habit-completion'), {
        type: 'bar',
        data: {
            labels: data.habitBreakdown.map(h => h.title),
            datasets: [{
                label: 'Completions (30d)',
                data: data.habitBreakdown.map(h => Number(h.completed_count)),
                backgroundColor: data.habitBreakdown.map(h => h.color_hex || '#6366f1'),
                borderRadius: 8
            }]
        },
        options: { responsive: true }
    });

    destroyChart('sleepScatter');
    state.charts.sleepScatter = new Chart(document.getElementById('chart-sleep-productivity'), {
        type: 'scatter',
        data: {
            datasets: [{
                label: 'Sleep (hrs) vs Score',
                data: data.dailySeries.map(d => ({ x: Number(d.sleep_hours), y: Number(d.productivity_score) })),
                backgroundColor: '#38bdf8'
            }]
        },
        options: { responsive: true, scales: { x: { title: { display: true, text: 'Sleep Hours' } }, y: { min: 0, max: 100 } } }
    });

    destroyChart('screenScatter');
    state.charts.screenScatter = new Chart(document.getElementById('chart-screen-productivity'), {
        type: 'scatter',
        data: {
            datasets: [{
                label: 'Screen Time (hrs) vs Score',
                data: data.dailySeries.map(d => ({ x: Number(d.screen_time_hours), y: Number(d.productivity_score) })),
                backgroundColor: '#f59e0b'
            }]
        },
        options: { responsive: true, scales: { x: { title: { display: true, text: 'Screen Time Hours' } }, y: { min: 0, max: 100 } } }
    });

    // Goal status doughnut via /api/goals
    apiFetch('/api/goals').then((gRes) => {
        const active = gRes.goals.filter(g => g.status === 'active').length;
        const completed = gRes.goals.filter(g => g.status === 'completed').length;
        destroyChart('goalStatus');
        state.charts.goalStatus = new Chart(document.getElementById('chart-goal-status'), {
            type: 'doughnut',
            data: {
                labels: ['Completed Goals', 'Active Goals'],
                datasets: [{
                    data: [completed, active],
                    backgroundColor: ['#10b981', '#6366f1']
                }]
            },
            options: { responsive: true }
        });
    }).catch(() => {});
}

// --- MACHINE LEARNING FORECASTING ---
async function runMlPrediction() {
    const banner = document.getElementById('ml-status-banner');
    banner.textContent = 'Running Scikit-learn regression model on your historical records...';
    try {
        const res = await apiFetch('/api/ml/predict', { method: 'POST' });
        if (!res.sufficient_data) {
            banner.textContent = res.message;
            document.getElementById('ml-metrics-row').classList.add('hidden');
            return;
        }

        banner.innerHTML = `<strong>Model Trained:</strong> ${escapeHtml(res.model_info.algorithm)} &bull; ${escapeHtml(res.model_info.note)}`;
        const metricsRow = document.getElementById('ml-metrics-row');
        metricsRow.classList.remove('hidden');
        metricsRow.innerHTML = `
            <div class="mini-stat"><span class="muted">Training Samples</span><strong>${res.model_info.training_samples} days</strong></div>
            <div class="mini-stat"><span class="muted">Model Fit (R²)</span><strong>${res.model_info.r2_score}</strong></div>
            <div class="mini-stat"><span class="muted">Mean Abs Error (MAE)</span><strong>±${res.model_info.mae_score} pts</strong></div>
            <div class="mini-stat"><span class="muted">Tomorrow Predicted</span><strong>${res.forecasts[0]?.predicted_score ?? 'N/A'}/100</strong></div>
        `;

        const factorsList = document.getElementById('ml-factors-list');
        factorsList.innerHTML = (res.feature_importance || []).map(f => `
            <div class="factor-row">
                <div class="factor-head">
                    <span>${escapeHtml(f.label)}</span>
                    <strong>${f.impact_pct}% (${f.direction === 'positive' ? '+' : '-'}${Math.abs(f.coefficient)})</strong>
                </div>
                <div class="progress-track">
                    <div class="progress-fill" style="width:${Math.min(100, f.impact_pct)}%; background:${f.direction === 'positive' ? '#10b981' : '#f59e0b'}"></div>
                </div>
            </div>
        `).join('');

        const pastDates = (res.in_sample_comparison || []).map(r => r.date);
        const pastActual = (res.in_sample_comparison || []).map(r => r.actual);
        const pastPred = (res.in_sample_comparison || []).map(r => r.predicted);

        const futureDates = (res.forecasts || []).map(f => f.target_date);
        const futurePred = (res.forecasts || []).map(f => f.predicted_score);

        const allLabels = [...pastDates, ...futureDates];
        const actualSeries = [...pastActual, ...futureDates.map(() => null)];
        const predictedSeries = [...pastPred, ...futurePred];

        destroyChart('mlChart');
        state.charts.mlChart = new Chart(document.getElementById('chart-ml-prediction'), {
            type: 'line',
            data: {
                labels: allLabels,
                datasets: [
                    {
                        label: 'Actual Score',
                        data: actualSeries,
                        borderColor: '#10b981',
                        backgroundColor: '#10b981',
                        tension: 0.3
                    },
                    {
                        label: 'ML Predicted / Forecast',
                        data: predictedSeries,
                        borderColor: '#6366f1',
                        borderDash: [6, 4],
                        tension: 0.3
                    }
                ]
            },
            options: { responsive: true, scales: { y: { min: 0, max: 100 } } }
        });

        showToast('ML productivity forecast updated.');
    } catch (err) {
        banner.textContent = err.message;
        showToast(err.message, true);
    }
}

// --- GOALS & RECOMMENDATIONS ---
async function loadGoals() {
    try {
        const res = await apiFetch('/api/goals');
        const recContainer = document.getElementById('smart-recommendations-list');
        recContainer.innerHTML = res.recommendations.map(r => `
            <div class="rec-item">
                <div class="habit-top">
                    <strong>${escapeHtml(r.title)}</strong>
                    <span class="pill">${escapeHtml(r.goal_type)}</span>
                </div>
                <p class="muted" style="margin:0.35rem 0 0.65rem">${escapeHtml(r.reason)}</p>
                <button class="btn btn-sm btn-secondary" data-adopt-rec='${JSON.stringify(r).replace(/'/g, "&apos;")}'>Adopt Goal</button>
            </div>
        `).join('');

        const goalsContainer = document.getElementById('goals-list');
        if (res.goals.length === 0) {
            goalsContainer.innerHTML = '<p class="muted">No goals created yet. Add a custom goal or adopt a smart recommendation.</p>';
        } else {
            goalsContainer.innerHTML = res.goals.map((g) => {
                const pct = Math.min(100, Math.round((Number(g.current_value) / Math.max(0.01, Number(g.target_value))) * 100));
                return `
                    <div class="goal-card">
                        <div class="habit-top">
                            <strong>${escapeHtml(g.title)}</strong>
                            <span class="pill">${g.status}</span>
                        </div>
                        <p class="muted" style="margin:0.35rem 0">Progress: ${g.current_value} / ${g.target_value} (${pct}%)</p>
                        <div class="progress-track" style="margin-bottom:0.75rem">
                            <div class="progress-fill" style="width:${pct}%"></div>
                        </div>
                        <div class="habit-actions">
                            ${g.status !== 'completed' ? `<button class="btn btn-sm btn-primary" data-complete-goal="${g.id}">Mark Complete</button>` : ''}
                            <button class="btn btn-sm btn-danger" data-delete-goal="${g.id}">Delete</button>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        showToast(err.message, true);
    }
}

// --- JOURNAL ---
async function loadJournals() {
    try {
        const res = await apiFetch('/api/journals');
        const list = document.getElementById('journal-list');
        if (res.entries.length === 0) {
            list.innerHTML = '<p class="muted">No journal entries yet. Write your first reflection above.</p>';
            return;
        }
        list.innerHTML = res.entries.map(j => `
            <div class="journal-item">
                <div class="habit-top">
                    <div>
                        <strong>${escapeHtml(j.title)}</strong>
                        <span class="muted"> &bull; ${j.entry_date} &bull; Mood: ${escapeHtml(j.mood)}</span>
                    </div>
                    <button class="btn btn-sm btn-danger" data-delete-journal="${j.id}">Delete</button>
                </div>
                <p style="margin-top:0.5rem; font-size:0.9rem">${escapeHtml(j.content)}</p>
            </div>
        `).join('');
    } catch (err) {
        showToast(err.message, true);
    }
}

// --- GAMIFICATION ---
async function loadGamification() {
    try {
        const res = await apiFetch('/api/gamification');
        document.getElementById('gam-points').textContent = res.points;
        document.getElementById('gam-level').textContent = `Level ${res.level} • ${res.nextLevelPoints - res.points} pts to Level ${res.level + 1}`;
        document.getElementById('gam-current-streak').textContent = `${res.currentStreak}d`;
        document.getElementById('gam-longest-streak').textContent = `${res.longestStreak}d`;

        document.getElementById('weekly-challenges-list').innerHTML = res.weeklyChallenges.map(c => {
            const pct = Math.min(100, Math.round((c.current / c.target) * 100));
            return `
                <div class="goal-card">
                    <div class="habit-top">
                        <strong>${escapeHtml(c.title)}</strong>
                        <span class="pill">+${c.reward} pts</span>
                    </div>
                    <p class="muted" style="margin:0.35rem 0">${c.current} / ${c.target} (${pct}%)</p>
                    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                </div>
            `;
        }).join('');

        document.getElementById('achievements-grid').innerHTML = res.achievements.map(a => `
            <div class="badge-card ${a.unlocked_at ? 'unlocked' : 'locked'}">
                <div class="habit-top">
                    <strong>${escapeHtml(a.title)}</strong>
                    <span class="pill">+${a.points_bonus} pts</span>
                </div>
                <p class="muted" style="margin:0.4rem 0">${escapeHtml(a.description)}</p>
                <small style="color:${a.unlocked_at ? 'var(--emerald)' : 'var(--text-muted)'}">
                    ${a.unlocked_at ? 'Unlocked' : 'Locked'}
                </small>
            </div>
        `).join('');
    } catch (err) {
        showToast(err.message, true);
    }
}

// --- NOTIFICATIONS ---
async function toggleNotificationsPanel() {
    const panel = document.getElementById('notif-panel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) {
        const res = await apiFetch('/api/notifications');
        const list = document.getElementById('notif-list');
        if (res.notifications.length === 0) {
            list.innerHTML = '<p class="muted">No notifications right now.</p>';
        } else {
            list.innerHTML = res.notifications.map(n => `
                <div class="notif-item ${n.is_read ? 'read' : ''}">
                    <h5>${escapeHtml(n.title)}</h5>
                    <p>${escapeHtml(n.message)}</p>
                </div>
            `).join('');
        }
    }
}

// --- GEMINI AI COACH ---
async function sendAiQuestion(questionText) {
    const chatBox = document.getElementById('ai-chat-history');
    const userMsg = document.createElement('div');
    userMsg.className = 'ai-msg user';
    userMsg.textContent = questionText;
    chatBox.appendChild(userMsg);

    const loadingMsg = document.createElement('div');
    loadingMsg.className = 'ai-msg assistant';
    loadingMsg.textContent = 'Analyzing your HabitLens records...';
    chatBox.appendChild(loadingMsg);
    chatBox.scrollTop = chatBox.scrollHeight;

    try {
        const res = await apiFetch('/api/ai/assistant', {
            method: 'POST',
            body: JSON.stringify({ question: questionText })
        });
        loadingMsg.textContent = res.answer;
    } catch (err) {
        loadingMsg.textContent = err.message;
    }
    chatBox.scrollTop = chatBox.scrollHeight;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// --- EVENT WIRING ---
document.addEventListener('DOMContentLoaded', async () => {
    initAuthHandlers();

    document.querySelectorAll('.nav-item').forEach((btn) => {
        btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('open-sidebar-btn').addEventListener('click', () => {
        document.getElementById('sidebar').classList.add('open');
    });
    document.getElementById('close-sidebar-btn').addEventListener('click', () => {
        document.getElementById('sidebar').classList.remove('open');
    });

    document.getElementById('theme-toggle-btn').addEventListener('click', async () => {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try {
            await apiFetch('/api/user/theme', { method: 'PATCH', body: JSON.stringify({ theme: next }) });
        } catch (_) {}
    });

    document.getElementById('notif-toggle-btn').addEventListener('click', toggleNotificationsPanel);
    document.getElementById('mark-all-read-btn').addEventListener('click', async () => {
        await apiFetch('/api/notifications/all/read', { method: 'PATCH' });
        document.getElementById('notif-badge').classList.add('hidden');
        toggleNotificationsPanel();
    });

    // Metrics Form
    document.getElementById('metrics-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const payload = {
                log_date: document.getElementById('metric-date').value,
                study_hours: document.getElementById('metric-study').value,
                sleep_hours: document.getElementById('metric-sleep').value,
                workout_minutes: document.getElementById('metric-workout').value,
                reading_minutes: document.getElementById('metric-reading').value,
                screen_time_hours: document.getElementById('metric-screen').value
            };
            const res = await apiFetch('/api/metrics', { method: 'POST', body: JSON.stringify(payload) });
            showToast(`Saved! Productivity Score: ${res.productivity_score}/100`);
            loadDashboard();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    // Habits Form & Actions
    document.getElementById('habit-filter-date').addEventListener('change', loadHabitsAndHeatmap);
    document.getElementById('habit-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const editId = document.getElementById('habit-edit-id').value;
        const payload = {
            title: document.getElementById('habit-title').value,
            category: document.getElementById('habit-category').value,
            target_frequency: document.getElementById('habit-frequency').value,
            points_reward: document.getElementById('habit-points').value,
            color_hex: document.getElementById('habit-color').value
        };
        try {
            if (editId) {
                await apiFetch(`/api/habits/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
                showToast('Habit updated.');
            } else {
                await apiFetch('/api/habits', { method: 'POST', body: JSON.stringify(payload) });
                showToast('Habit added.');
            }
            resetHabitForm();
            loadHabitsAndHeatmap();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('habit-cancel-edit-btn').addEventListener('click', resetHabitForm);

    document.getElementById('habits-list').addEventListener('click', async (e) => {
        const toggleId = e.target.dataset.toggleHabit;
        const deleteId = e.target.dataset.deleteHabit;
        const editJson = e.target.dataset.editHabit;

        if (toggleId) {
            const date = document.getElementById('habit-filter-date').value || state.today;
            const res = await apiFetch(`/api/habits/${toggleId}/toggle`, {
                method: 'POST',
                body: JSON.stringify({ date })
            });
            showToast(res.completed ? `Habit completed! (+${res.pointDelta} pts)` : 'Habit unchecked.');
            loadHabitsAndHeatmap();
        } else if (deleteId) {
            await apiFetch(`/api/habits/${deleteId}`, { method: 'DELETE' });
            showToast('Habit deleted.');
            loadHabitsAndHeatmap();
        } else if (editJson) {
            const h = JSON.parse(editJson);
            document.getElementById('habit-edit-id').value = h.id;
            document.getElementById('habit-title').value = h.title;
            document.getElementById('habit-category').value = h.category;
            document.getElementById('habit-frequency').value = h.target_frequency;
            document.getElementById('habit-points').value = h.points_reward;
            document.getElementById('habit-color').value = h.color_hex;
            document.getElementById('habit-submit-btn').textContent = 'Update Habit';
            document.getElementById('habit-cancel-edit-btn').classList.remove('hidden');
        }
    });

    // ML Predict Button
    document.getElementById('run-ml-btn').addEventListener('click', runMlPrediction);

    // Goals Form & Actions
    document.getElementById('goal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await apiFetch('/api/goals', {
                method: 'POST',
                body: JSON.stringify({
                    title: document.getElementById('goal-title').value,
                    goal_type: document.getElementById('goal-type').value,
                    metric_key: document.getElementById('goal-metric').value,
                    target_value: document.getElementById('goal-target').value,
                    deadline: document.getElementById('goal-deadline').value || null
                })
            });
            document.getElementById('goal-title').value = '';
            showToast('Goal created.');
            loadGoals();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('smart-recommendations-list').addEventListener('click', async (e) => {
        const recStr = e.target.dataset.adoptRec;
        if (!recStr) return;
        const rec = JSON.parse(recStr);
        await apiFetch('/api/goals', {
            method: 'POST',
            body: JSON.stringify({
                title: rec.title,
                description: rec.reason,
                goal_type: rec.goal_type,
                metric_key: rec.metric_key,
                target_value: rec.target_value,
                is_ai_recommended: true
            })
        });
        showToast('Smart goal added to your active goals!');
        loadGoals();
    });

    document.getElementById('goals-list').addEventListener('click', async (e) => {
        const completeId = e.target.dataset.completeGoal;
        const deleteId = e.target.dataset.deleteGoal;
        if (completeId) {
            const res = await apiFetch(`/api/goals/${completeId}/progress`, { method: 'PATCH', body: JSON.stringify({}) });
            showToast(res.message);
            loadGoals();
        } else if (deleteId) {
            await apiFetch(`/api/goals/${deleteId}`, { method: 'DELETE' });
            showToast('Goal deleted.');
            loadGoals();
        }
    });

    // Journal Form & Actions
    document.getElementById('journal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const res = await apiFetch('/api/journals', {
                method: 'POST',
                body: JSON.stringify({
                    entry_date: document.getElementById('journal-date').value,
                    mood: document.getElementById('journal-mood').value,
                    title: document.getElementById('journal-title').value,
                    content: document.getElementById('journal-content').value
                })
            });
            document.getElementById('journal-title').value = '';
            document.getElementById('journal-content').value = '';
            showToast(res.message);
            loadJournals();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('journal-list').addEventListener('click', async (e) => {
        const delId = e.target.dataset.deleteJournal;
        if (!delId) return;
        await apiFetch(`/api/journals/${delId}`, { method: 'DELETE' });
        showToast('Journal entry deleted.');
        loadJournals();
    });

    // Gemini AI Assistant
    document.querySelectorAll('.chip-btn').forEach((chip) => {
        chip.addEventListener('click', () => sendAiQuestion(chip.dataset.aiPrompt));
    });

    document.getElementById('ai-chat-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('ai-question-input');
        const q = input.value.trim();
        if (!q) return;
        input.value = '';
        sendAiQuestion(q);
    });

    // Check existing session on startup
    try {
        const me = await apiFetch('/api/auth/me');
        if (me.authenticated && me.user) {
            state.user = me.user;
            enterApp();
        }
    } catch (_) {
        // Stay on login screen
    }
});

function resetHabitForm() {
    document.getElementById('habit-edit-id').value = '';
    document.getElementById('habit-title').value = '';
    document.getElementById('habit-submit-btn').textContent = 'Add Habit';
    document.getElementById('habit-cancel-edit-btn').classList.add('hidden');
}
