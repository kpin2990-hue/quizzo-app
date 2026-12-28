const isStandalone = window.location.protocol === 'file:' || typeof io === 'undefined';
const socket = isStandalone ? window.QuizzoOffline.createSocket() : io();

const app = {
  user: null,
  token: localStorage.getItem('quizzo_token') || null,
  stats: {},
  quizzes: [],
  leaderboard: [],
  notifications: [],
  activeRooms: [],
  currentView: 'home',

  // Solo quiz state
  playState: {
    quiz: null,
    index: 0,
    answers: [],
    remainingSeconds: 0,
    endTimestamp: 0,
    timerId: null,
    startedAt: 0,
    violations: 0,
    antiCheatBound: false,
  },

  lastAttemptsList: [],

  // Live room state
  liveState: {
    room: null,
    isHost: false,
    question: null,
    selectedOption: null,
    answered: false,
    timerId: null,
    remainingSeconds: 0,
  },

  async init() {
    this.initTheme();
    this.bindForms();
    this.bindSocket();
    await this.restoreSession();
    await this.bootstrap();
    this.addQuestionBuilderRow();
    this.addQuestionBuilderRow();
    const resumed = await this.tryResumeSoloQuiz();
    if (!resumed) this.navigate('home');
  },

  initTheme() {
    const saved = localStorage.getItem('quizzo_theme') || 'light';
    this.applyTheme(saved);
  },

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('quizzo_theme', theme);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.innerHTML = theme === 'dark'
        ? '<i class="fa-solid fa-sun"></i> Light'
        : '<i class="fa-solid fa-moon"></i> Dark';
    }
  },

  toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    this.applyTheme(current === 'dark' ? 'light' : 'dark');
  },

  isStrongPassword(pw) {
    const s = String(pw || '');
    return s.length >= 8 && /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s) && /[^A-Za-z0-9]/.test(s);
  },

  updatePwRules(pw, containerId) {
    const box = document.getElementById(containerId);
    if (!box) return;
    const s = String(pw || '');
    const checks = {
      len: s.length >= 8,
      upper: /[A-Z]/.test(s),
      lower: /[a-z]/.test(s),
      num: /[0-9]/.test(s),
      sym: /[^A-Za-z0-9]/.test(s),
    };
    box.querySelectorAll('.pw-rule').forEach((el) => {
      el.classList.toggle('ok', Boolean(checks[el.dataset.rule]));
    });
  },

  launchConfetti() {
    const colors = ['#4f46e5', '#ec4899', '#10b981', '#f59e0b', '#06b6d4', '#8b5cf6'];
    for (let i = 0; i < 48; i++) {
      const piece = document.createElement('div');
      piece.className = 'confetti-piece';
      piece.style.left = `${Math.random() * 100}vw`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = `${Math.random() * 0.5}s`;
      piece.style.animationDuration = `${2 + Math.random() * 1.4}s`;
      document.body.appendChild(piece);
      setTimeout(() => piece.remove(), 3600);
    }
  },

  toast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const icon = type === 'success' ? 'fa-circle-check' : type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-info';
    el.innerHTML = `<i class="fa-solid ${icon}"></i><span>${this.escapeHtml(msg)}</span>`;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  },

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  async api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (isStandalone) {
      const data = await window.QuizzoOffline.api(url, { ...options, headers });
      if ((options.method || 'GET').toUpperCase() !== 'GET') {
        window.QuizzoOffline.refreshBroadcast(this);
      }
      return data;
    }
    const res = await fetch(url, { ...options, headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },

  async restoreSession() {
    if (!this.token) {
      this.updateAuthUI();
      return;
    }
    try {
      const { user } = await this.api('/api/auth/me');
      this.user = user;
    } catch {
      this.token = null;
      localStorage.removeItem('quizzo_token');
      this.user = null;
    }
    this.updateAuthUI();
  },

  async bootstrap() {
    try {
      const data = await this.api('/api/bootstrap');
      this.stats = data.stats;
      this.leaderboard = data.leaderboard;
      this.quizzes = data.quizzes;
      this.notifications = data.notifications;
      this.activeRooms = data.activeRooms;
      this.renderGlobalStats();
      this.renderHomeLeaderboard();
      this.populateQuizFilters();
    } catch (err) {
      this.toast('Failed to load initial data', 'error');
    }
  },

  bindSocket() {
    socket.on('connect', () => {
      document.getElementById('socket-status').innerHTML = '<span class="live-dot"></span> Real-Time Connected';
      const savedHost = sessionStorage.getItem('quizzo_live_host');
      if (savedHost) {
        try {
          const { roomCode, hostToken } = JSON.parse(savedHost);
          socket.emit('room:rejoin', { roomCode, hostToken }, (res) => {
            if (res?.room) {
              this.liveState.room = res.room;
              this.liveState.isHost = true;
              if (res.question) {
                this.liveState.question = res.question;
                this.startLiveQuestionTimer(res.question.duration);
              }
              if (this.currentView === 'live') this.renderLiveRoomStage();
            } else {
              sessionStorage.removeItem('quizzo_live_host');
            }
          });
        } catch {
          sessionStorage.removeItem('quizzo_live_host');
        }
      }
    });

    socket.on('disconnect', () => {
      document.getElementById('socket-status').innerHTML = '<span class="live-dot" style="background:var(--danger);"></span> Reconnecting...';
    });

    socket.on('stats:update', (stats) => {
      this.stats = stats;
      this.renderGlobalStats();
      if (this.currentView === 'dashboard') this.renderDashboard();
      if (this.currentView === 'admin') this.renderAdminPanel();
    });

    socket.on('leaderboard:update', (lb) => {
      this.leaderboard = lb;
      if (this.currentView === 'leaderboard') this.loadLeaderboard();
      if (this.currentView === 'dashboard') this.renderDashboard();
      if (this.currentView === 'admin') this.renderAdminPanel();
    });

    socket.on('otp:dispatched', ({ email, otp }) => {
      const resetEmail = (document.getElementById('reset-email')?.value || '').trim().toLowerCase();
      if (resetEmail && resetEmail === email) {
        const box = document.getElementById('reset-otp-live-box');
        const prev = document.getElementById('reset-otp-preview');
        if (box && prev) {
          prev.textContent = otp;
          box.classList.remove('hidden');
        }
      }
    });

    socket.on('notifications:update', (notes) => {
      this.notifications = notes;
      if (this.currentView === 'dashboard') this.renderDashboard();
    });

    socket.on('quizzes:update', async () => {
      const { quizzes } = await this.api('/api/quizzes');
      this.quizzes = quizzes;
      this.populateQuizFilters();
      if (this.currentView === 'quizzes') this.renderQuizzes();
    });

    socket.on('rooms:list', (rooms) => {
      this.activeRooms = rooms;
      document.getElementById('hero-active-rooms').textContent = rooms.length;
      this.renderActiveRoomsList();
    });

    // Live Room Events
    socket.on('room:state', (room) => {
      this.liveState.room = room;
      this.renderLiveRoomStage();
    });

    socket.on('room:question', ({ room, question }) => {
      this.liveState.room = room;
      this.liveState.question = question;
      this.liveState.selectedOption = null;
      this.liveState.answered = false;
      this.startLiveQuestionTimer(question.duration);
      this.renderLiveRoomStage();
    });

    socket.on('room:reveal', ({ room, correctIndex, explanation }) => {
      this.stopLiveQuestionTimer();
      this.liveState.room = room;
      this.renderLiveReveal(correctIndex, explanation);
    });

    socket.on('room:finished', ({ room, results }) => {
      this.stopLiveQuestionTimer();
      this.liveState.room = room;
      this.renderLiveFinished(results);
      this.toast('Live Quiz Finished! Results saved to leaderboard.', 'success');
    });

    socket.on('room:closed', ({ message }) => {
      this.stopLiveQuestionTimer();
      this.liveState.room = null;
      this.toast(message || 'Room closed', 'warning');
      this.renderLiveRoomStage();
    });
  },

  bindForms() {
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;
      await this.login(email, password);
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = document.getElementById('reg-password').value;
      if (!this.isStrongPassword(pw)) {
        return this.toast('Password must be 8+ chars with Capital, Small, Number & Symbol!', 'error');
      }
      try {
        const body = {
          name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          phone: document.getElementById('reg-phone').value,
          course: document.getElementById('reg-course').value,
          password: pw,
        };
        const { token, user } = await this.api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        this.token = token;
        this.user = user;
        localStorage.setItem('quizzo_token', token);
        this.updateAuthUI();
        await this.bootstrap();
        this.toast(`Welcome to Quizzo, ${user.name}!`, 'success');
        this.navigate('dashboard');
      } catch (err) {
        this.toast(err.message, 'error');
      }
    });

    document.getElementById('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { user } = await this.api('/api/auth/profile', {
          method: 'PUT',
          body: JSON.stringify({
            name: document.getElementById('prof-name').value,
            phone: document.getElementById('prof-phone').value,
            course: document.getElementById('prof-course').value,
          }),
        });
        this.user = user;
        this.updateAuthUI();
        this.toast('Profile updated!', 'success');
      } catch (err) {
        this.toast(err.message, 'error');
      }
    });

    document.getElementById('create-quiz-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleCreateQuiz();
    });

    document.getElementById('reset-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newPw = document.getElementById('reset-password').value;
      const confirmPw = document.getElementById('reset-confirm-password').value;
      if (newPw !== confirmPw) {
        return this.toast('New password and Confirm password do not match!', 'error');
      }
      if (!this.isStrongPassword(newPw)) {
        return this.toast('New password must be 8+ chars with Capital, Small, Number & Symbol!', 'error');
      }
      try {
        const res = await this.api('/api/auth/reset-password-otp', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('reset-email').value,
            otp: document.getElementById('reset-otp').value,
            newPassword: newPw,
          }),
        });
        this.toast(res.message || 'Password updated!', 'success');
        document.getElementById('reset-form').reset();
        document.getElementById('reset-otp-live-box').classList.add('hidden');
        this.navigate('login');
      } catch (err) {
        this.toast(err.message, 'error');
      }
    });
  },

  async requestResetOtp() {
    const email = document.getElementById('reset-email').value.trim();
    if (!email) return this.toast('Please enter your registered email first.', 'error');
    try {
      const res = await this.api('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      if (res.demoOtp) {
        document.getElementById('reset-otp-preview').textContent = res.demoOtp;
        document.getElementById('reset-otp-live-box').classList.remove('hidden');
      }
      this.toast(res.message || 'OTP sent!', 'success');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  async login(email, password) {
    try {
      const { token, user } = await this.api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      this.token = token;
      this.user = user;
      localStorage.setItem('quizzo_token', token);
      this.updateAuthUI();
      await this.bootstrap();
      this.toast(`Welcome back, ${user.name}!`, 'success');
      this.navigate('dashboard');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  async logout() {
    try {
      await this.api('/api/auth/logout', { method: 'POST' });
    } catch {}
    this.token = null;
    this.user = null;
    this.quizzes = [];
    this.leaderboard = [];
    this.notifications = [];
    this.lastAttemptsList = [];
    localStorage.removeItem('quizzo_token');
    this.updateAuthUI();
    this.toast('Logged out successfully');
    this.navigate('home');
  },

  updateAuthUI() {
    const guestEl = document.getElementById('nav-guest-actions');
    const userEl = document.getElementById('nav-user-actions');
    const createBtn = document.getElementById('sidebar-create-btn');
    const adminBtn = document.getElementById('sidebar-admin-btn');
    const lbSideBtn = document.getElementById('sidebar-leaderboard-btn');
    const lbNavLink = document.getElementById('nav-leaderboard-link');
    const filterAllBtn = document.getElementById('filter-all-results');
    const isAdmin = this.user?.role === 'admin';

    document.querySelectorAll('.auth-only').forEach((el) => {
      el.classList.toggle('hidden', !this.user);
    });

    if (this.user) {
      guestEl.classList.add('hidden');
      userEl.classList.remove('hidden');
      document.getElementById('nav-user-name').textContent = this.user.name.split(' ')[0];
      document.getElementById('live-player-name').value = this.user.name;
      if (createBtn) createBtn.classList.toggle('hidden', !isAdmin);
      if (adminBtn) adminBtn.classList.toggle('hidden', !isAdmin);
      if (lbSideBtn) lbSideBtn.classList.toggle('hidden', !isAdmin);
      if (lbNavLink) lbNavLink.classList.toggle('hidden', !isAdmin);
      if (filterAllBtn) filterAllBtn.classList.toggle('hidden', !isAdmin);
    } else {
      guestEl.classList.remove('hidden');
      userEl.classList.add('hidden');
      if (createBtn) createBtn.classList.add('hidden');
      if (adminBtn) adminBtn.classList.add('hidden');
      if (lbSideBtn) lbSideBtn.classList.add('hidden');
      if (lbNavLink) lbNavLink.classList.add('hidden');
      if (filterAllBtn) filterAllBtn.classList.add('hidden');
    }
  },

  navigate(view) {
    const isPublic = ['home', 'login', 'register', 'reset'].includes(view);
    if (!isPublic && !this.user) {
      this.toast('Please login or register first to access Quizzo!', 'warning');
      view = 'login';
    }
    if (this.currentView === 'play' && view !== 'play' && view !== 'result') {
      this.stopSoloTimer();
    }
    this.currentView = view;

    // Hide public views
    ['home', 'login', 'register', 'reset'].forEach((v) => {
      document.getElementById(`view-${v}`).classList.add('hidden');
    });

    const appShell = document.getElementById('app-shell');
    const showPublic = ['home', 'login', 'register', 'reset'].includes(view);

    if (showPublic) {
      appShell.classList.add('hidden');
      document.getElementById(`view-${view}`).classList.remove('hidden');
    } else {
      appShell.classList.remove('hidden');
      document.querySelectorAll('.app-view').forEach((el) => el.classList.add('hidden'));
      document.getElementById(`view-${view}`).classList.remove('hidden');
    }

    // Active nav highlight
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-nav') === view);
    });

    // View initializers
    if (view === 'dashboard') this.renderDashboard();
    if (view === 'quizzes') this.renderQuizzes();
    if (view === 'leaderboard') this.loadLeaderboard();
    if (view === 'results') this.loadResults(this.user?.role === 'admin' ? 'all' : 'mine');
    if (view === 'live') {
      this.renderActiveRoomsList();
      this.renderLiveRoomStage();
    }
    if (view === 'admin') this.renderAdminPanel();
    if (view === 'profile') this.renderProfile();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  renderGlobalStats() {
    const heroRooms = document.getElementById('hero-active-rooms');
    if (heroRooms) heroRooms.textContent = this.stats.activeRoomsCount ?? 0;
    const homeRooms = document.getElementById('home-active-rooms-count');
    if (homeRooms) homeRooms.textContent = this.stats.activeRoomsCount ?? 0;
  },

  renderHomeLeaderboard() {
    // Public leaderboard removed; live leaderboard is shown in Admin Conduct Panel
  },

  populateQuizFilters() {
    const categories = [...new Set(this.quizzes.map((q) => q.category))];
    const catSelect = document.getElementById('quiz-category-filter');
    catSelect.innerHTML = '<option value="all">All Categories</option>' +
      categories.map((c) => `<option value="${this.escapeHtml(c)}">${this.escapeHtml(c)}</option>`).join('');

    const lbSelect = document.getElementById('leaderboard-quiz-filter');
    lbSelect.innerHTML = '<option value="">Overall Rankings</option>' +
      this.quizzes.map((q) => `<option value="${q.id}">${this.escapeHtml(q.title)}</option>`).join('');

    const hostSelect = document.getElementById('live-host-quiz');
    hostSelect.innerHTML = this.quizzes
      .map((q) => `<option value="${q.id}">${this.escapeHtml(q.title)} (${q.questionCount} Qs)</option>`)
      .join('');
  },

  async renderDashboard() {
    const nameEl = document.getElementById('dash-username');
    nameEl.textContent = this.user ? this.user.name.split(' ')[0] : 'Guest';

    const { attempts } = await this.api('/api/attempts');
    const myAttempts = this.user ? attempts.filter((a) => a.userId === this.user.id) : attempts;

    document.getElementById('kpi-quizzes').textContent = this.quizzes.length;
    const myEntry = this.user ? this.leaderboard.find((l) => l.userId === this.user.id) : null;
    document.getElementById('kpi-rank').textContent = myEntry ? `#${myEntry.rank}` : '#--';

    const avg = myAttempts.length
      ? Math.round(myAttempts.reduce((s, a) => s + a.percentage, 0) / myAttempts.length)
      : 0;
    document.getElementById('kpi-avg').textContent = `${avg}%`;
    document.getElementById('kpi-attempts').textContent = myAttempts.length;

    // Category performance
    const catMap = {};
    for (const att of myAttempts) {
      if (!catMap[att.category]) catMap[att.category] = { sum: 0, count: 0 };
      catMap[att.category].sum += att.percentage;
      catMap[att.category].count += 1;
    }
    const catContainer = document.getElementById('dash-category-progress');
    const catKeys = Object.keys(catMap);
    if (!catKeys.length) {
      catContainer.innerHTML = '<p style="color:var(--muted);">Complete a quiz to see your category-wise performance bars.</p>';
    } else {
      catContainer.innerHTML = catKeys
        .map((cat) => {
          const pct = Math.round(catMap[cat].sum / catMap[cat].count);
          return `
            <div class="progress-item">
              <div class="progress-label"><span>${this.escapeHtml(cat)}</span><span>${pct}%</span></div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
            </div>
          `;
        })
        .join('');
    }

    // Notifications
    const noteEl = document.getElementById('dash-notifications');
    noteEl.innerHTML = this.notifications.slice(0, 8).map((n) => {
      const icon = n.type === 'trophy' ? 'fa-trophy' : n.type === 'quiz' ? 'fa-circle-question' : 'fa-bell';
      return `
        <div class="notify-item">
          <i class="fa-solid ${icon}"></i>
          <div>
            <strong style="font-size:0.9rem;">${this.escapeHtml(n.title)}</strong>
            <p style="font-size:0.82rem; color:var(--muted);">${this.escapeHtml(n.message)}</p>
          </div>
        </div>
      `;
    }).join('');

    // Recent attempts
    const tbody = document.getElementById('dash-recent-body');
    tbody.innerHTML = attempts.slice(0, 6).map((a) => `
      <tr>
        <td><strong>${this.escapeHtml(a.quizTitle)}</strong></td>
        <td>${this.escapeHtml(a.userName)}</td>
        <td><span class="badge ${a.mode === 'live' ? 'badge-primary' : 'badge-warning'}">${a.mode.toUpperCase()}</span></td>
        <td><strong>${a.score}</strong></td>
        <td><span class="badge ${a.percentage >= 70 ? 'badge-success' : 'badge-danger'}">${a.percentage}%</span></td>
        <td>${new Date(a.createdAt).toLocaleDateString()}</td>
        <td><button class="btn btn-secondary btn-sm" onclick="app.startSoloQuiz('${a.quizId}')">Retake</button></td>
      </tr>
    `).join('');
  },

  renderQuizzes() {
    const search = document.getElementById('quiz-search').value.toLowerCase();
    const cat = document.getElementById('quiz-category-filter').value;
    const filtered = this.quizzes.filter((q) => {
      const matchSearch = q.title.toLowerCase().includes(search) || q.description.toLowerCase().includes(search);
      const matchCat = cat === 'all' || q.category === cat;
      return matchSearch && matchCat;
    });

    const grid = document.getElementById('quizzes-grid');
    if (!filtered.length) {
      grid.innerHTML = '<div class="panel"><p style="color:var(--muted);">No matching quizzes found.</p></div>';
      return;
    }

    grid.innerHTML = filtered.map((q) => `
      <div class="quiz-card">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <span class="badge badge-primary">${this.escapeHtml(q.category)}</span>
            <span class="badge badge-warning">${this.escapeHtml(q.difficulty)}</span>
          </div>
          <h3 style="margin-bottom:6px;">${this.escapeHtml(q.title)}</h3>
          <p style="font-size:0.88rem; color:var(--muted);">${this.escapeHtml(q.description)}</p>
        </div>
        <div>
          <div class="quiz-meta" style="margin-bottom:14px;">
            <span><i class="fa-solid fa-circle-question"></i> ${q.questionCount} Questions</span>
            <span><i class="fa-solid fa-clock"></i> ${Math.round(q.durationSeconds / 60)} min</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" style="flex:1;" onclick="app.startSoloQuiz('${q.id}')">
              <i class="fa-solid fa-play"></i> Start Solo
            </button>
            <button class="btn btn-secondary btn-sm" onclick="app.quickHostLive('${q.id}')">
              <i class="fa-solid fa-bolt"></i> Host Live
            </button>
            ${this.user?.role === 'admin' ? `
              <button class="btn btn-outline btn-sm" onclick="app.editQuiz('${q.id}')" title="Edit Quiz"><i class="fa-solid fa-pen"></i></button>
              <button class="btn btn-danger btn-sm" onclick="app.deleteQuiz('${q.id}')" title="Delete Quiz"><i class="fa-solid fa-trash"></i></button>
            ` : ''}
          </div>
        </div>
      </div>
    `).join('');
  },

  // ---------------- SOLO QUIZ ENGINE (WITH AUTO-SAVE) ----------------
  saveSoloProgress() {
    if (!this.playState.quiz) return;
    localStorage.setItem(
      'quizzo_solo_progress',
      JSON.stringify({
        quizId: this.playState.quiz.id,
        index: this.playState.index,
        answers: this.playState.answers,
        endTimestamp: this.playState.endTimestamp,
        startedAt: this.playState.startedAt,
      })
    );
  },

  clearSoloProgress() {
    localStorage.removeItem('quizzo_solo_progress');
  },

  async tryResumeSoloQuiz() {
    const raw = localStorage.getItem('quizzo_solo_progress');
    if (!raw) return false;
    try {
      const saved = JSON.parse(raw);
      const remaining = Math.floor((saved.endTimestamp - Date.now()) / 1000);
      if (remaining <= 5) {
        this.clearSoloProgress();
        return false;
      }
      const { quiz } = await this.api(`/api/quizzes/${saved.quizId}`);
      this.playState = {
        quiz,
        index: saved.index || 0,
        answers: Array.isArray(saved.answers) ? saved.answers : new Array(quiz.questions.length).fill(-1),
        remainingSeconds: remaining,
        endTimestamp: saved.endTimestamp,
        timerId: null,
        startedAt: saved.startedAt || Date.now(),
      };
      this.navigate('play');
      this.renderSoloQuestion();
      this.startSoloTimer();
      this.toast('Resumed your in-progress quiz!', 'info');
      return true;
    } catch {
      this.clearSoloProgress();
      return false;
    }
  },

  shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  },

  bindAntiCheat() {
    if (this.playState.antiCheatBound) return;
    this.playState.antiCheatBound = true;

    this._onVisChange = () => {
      if (this.currentView === 'play' && document.hidden) {
        this.recordCheatViolation('Tab switch detected!');
      }
    };
    this._onCopyBlock = (e) => {
      if (this.currentView === 'play') {
        e.preventDefault();
        this.toast('Copy/Cut is disabled during the exam!', 'warning');
      }
    };
    this._onCtxBlock = (e) => {
      if (this.currentView === 'play') {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', this._onVisChange);
    document.addEventListener('copy', this._onCopyBlock);
    document.addEventListener('cut', this._onCopyBlock);
    document.addEventListener('contextmenu', this._onCtxBlock);
  },

  unbindAntiCheat() {
    if (!this.playState.antiCheatBound) return;
    this.playState.antiCheatBound = false;
    document.removeEventListener('visibilitychange', this._onVisChange);
    document.removeEventListener('copy', this._onCopyBlock);
    document.removeEventListener('cut', this._onCopyBlock);
    document.removeEventListener('contextmenu', this._onCtxBlock);
  },

  recordCheatViolation(reason) {
    if (this.currentView !== 'play' || !this.playState.quiz) return;
    this.playState.violations = (this.playState.violations || 0) + 1;
    const badge = document.getElementById('play-warnings-badge');
    if (badge) badge.textContent = `Warnings: ${this.playState.violations} / 3`;
    this.saveSoloProgress();

    if (this.playState.violations >= 3) {
      this.toast('3 Anti-Cheat warnings reached! Auto-submitting your quiz.', 'error');
      this.submitSoloQuiz(true);
    } else {
      this.toast(`Warning ${this.playState.violations}/3: ${reason}`, 'warning');
    }
  },

  async startSoloQuiz(quizId) {
    if (!this.user) {
      this.toast('Please login or register first to start the quiz!', 'warning');
      this.navigate('login');
      return;
    }
    try {
      const { quiz } = await this.api(`/api/quizzes/${quizId}`);
      this.stopSoloTimer();
      quiz.questions = this.shuffleArray(quiz.questions);
      const now = Date.now();
      this.playState = {
        quiz,
        index: 0,
        answers: new Array(quiz.questions.length).fill(-1),
        remainingSeconds: quiz.durationSeconds,
        endTimestamp: now + quiz.durationSeconds * 1000,
        timerId: null,
        startedAt: now,
        violations: 0,
        antiCheatBound: false,
      };
      this.saveSoloProgress();
      this.navigate('play');
      this.bindAntiCheat();
      const badge = document.getElementById('play-warnings-badge');
      if (badge) badge.textContent = 'Warnings: 0 / 3';
      this.renderSoloQuestion();
      this.startSoloTimer();
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  startSoloTimer() {
    this.updateSoloTimerDisplay();
    this.playState.timerId = setInterval(() => {
      this.playState.remainingSeconds = Math.max(0, Math.floor((this.playState.endTimestamp - Date.now()) / 1000));
      this.updateSoloTimerDisplay();
      if (this.playState.remainingSeconds <= 0) {
        this.stopSoloTimer();
        this.toast('Time is up! Auto-submitting your quiz.', 'warning');
        this.submitSoloQuiz(true);
      }
    }, 1000);
  },

  stopSoloTimer() {
    if (this.playState.timerId) {
      clearInterval(this.playState.timerId);
      this.playState.timerId = null;
    }
    this.unbindAntiCheat();
  },

  updateSoloTimerDisplay() {
    const s = Math.max(0, this.playState.remainingSeconds);
    const min = String(Math.floor(s / 60)).padStart(2, '0');
    const sec = String(s % 60).padStart(2, '0');
    document.getElementById('play-timer-text').textContent = `${min}:${sec}`;
    document.getElementById('play-timer').classList.toggle('danger', s <= 30);
  },

  renderSoloQuestion() {
    const { quiz, index, answers } = this.playState;
    const q = quiz.questions[index];

    document.getElementById('play-quiz-title').textContent = quiz.title;
    document.getElementById('play-quiz-meta').textContent = `${quiz.category} • ${quiz.difficulty}`;
    document.getElementById('play-q-counter').textContent = `Question ${index + 1} of ${quiz.questions.length}`;
    document.getElementById('play-q-text').textContent = q.text;

    const answeredCount = answers.filter((a) => a !== -1).length;
    document.getElementById('play-progress-bar').style.width = `${Math.round((answeredCount / quiz.questions.length) * 100)}%`;

    document.getElementById('play-dots').innerHTML = quiz.questions
      .map((_, i) => {
        const cls = i === index ? 'current' : answers[i] !== -1 ? 'answered' : '';
        return `<button class="q-dot ${cls}" onclick="app.jumpQuestion(${i})">${i + 1}</button>`;
      })
      .join('');

    const letters = ['A', 'B', 'C', 'D'];
    document.getElementById('play-options').innerHTML = q.options
      .map((opt, i) => `
        <button class="option-btn ${answers[index] === i ? 'selected' : ''}" onclick="app.selectSoloOption(${i})">
          <span class="badge badge-primary">${letters[i] || i + 1}</span>
          <span>${this.escapeHtml(opt)}</span>
        </button>
      `)
      .join('');

    document.getElementById('play-prev-btn').disabled = index === 0;
    document.getElementById('play-next-btn').disabled = index === quiz.questions.length - 1;
  },

  selectSoloOption(optIdx) {
    this.playState.answers[this.playState.index] = optIdx;
    this.saveSoloProgress();
    this.renderSoloQuestion();
  },

  jumpQuestion(i) {
    this.playState.index = i;
    this.saveSoloProgress();
    this.renderSoloQuestion();
  },

  prevQuestion() {
    if (this.playState.index > 0) {
      this.playState.index -= 1;
      this.saveSoloProgress();
      this.renderSoloQuestion();
    }
  },

  nextQuestion() {
    if (this.playState.index < this.playState.quiz.questions.length - 1) {
      this.playState.index += 1;
      this.saveSoloProgress();
      this.renderSoloQuestion();
    }
  },

  async submitSoloQuiz(auto = false) {
    this.stopSoloTimer();
    this.clearSoloProgress();
    const { quiz, answers, startedAt, violations } = this.playState;
    const timeTakenSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const answerMap = {};
    quiz.questions.forEach((q, idx) => {
      answerMap[q.id] = answers[idx];
    });
    try {
      const { attempt, breakdown } = await this.api(`/api/quizzes/${quiz.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers,
          answerMap,
          timeTakenSeconds,
          violations: violations || 0,
          playerName: this.user ? this.user.name : 'Guest Student',
        }),
      });
      this.renderSoloResult(attempt, breakdown);
      this.navigate('result');
      if (!auto) this.toast('Quiz submitted! Result & leaderboard updated.', 'success');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  renderSoloResult(attempt, breakdown) {
    document.getElementById('res-title').textContent = attempt.quizTitle;
    document.getElementById('res-subtitle').textContent = `Submitted by ${attempt.userName}`;
    document.getElementById('res-score').textContent = `${attempt.score}/100`;
    document.getElementById('res-accuracy').textContent = `${attempt.percentage}%`;
    document.getElementById('res-correct').textContent = `${attempt.correctCount}/${attempt.totalQuestions}`;
    document.getElementById('res-time').textContent = `${attempt.timeTakenSeconds}s`;

    const badge = document.getElementById('res-badge');
    if (attempt.percentage >= 80) {
      badge.className = 'badge badge-success';
      badge.textContent = 'Excellent Performance 🏆';
      this.launchConfetti();
    } else if (attempt.percentage >= 70) {
      badge.className = 'badge badge-primary';
      badge.textContent = 'Great Job 🎉';
      this.launchConfetti();
    } else if (attempt.percentage >= 50) {
      badge.className = 'badge badge-primary';
      badge.textContent = 'Good Effort 👍';
    } else {
      badge.className = 'badge badge-danger';
      badge.textContent = 'Keep Practicing 💪';
    }

    document.getElementById('res-breakdown').innerHTML = breakdown
      .map((item, idx) => {
        const userAns = item.selectedIndex >= 0 ? item.options[item.selectedIndex] : 'Not Answered';
        const correctAns = item.options[item.correctIndex];
        return `
          <div style="padding:16px; border:1px solid var(--border); border-radius:12px; margin-bottom:12px; background:${item.isCorrect ? '#f0fdf4' : '#fef2f2'};">
            <div style="display:flex; justify-content:space-between; gap:10px; margin-bottom:6px;">
              <strong>Q${idx + 1}. ${this.escapeHtml(item.text)}</strong>
              <span class="badge ${item.isCorrect ? 'badge-success' : 'badge-danger'}">${item.isCorrect ? 'Correct' : 'Incorrect'}</span>
            </div>
            <p style="font-size:0.88rem;">Your Answer: <strong>${this.escapeHtml(userAns)}</strong></p>
            ${!item.isCorrect ? `<p style="font-size:0.88rem; color:#15803d;">Correct Answer: <strong>${this.escapeHtml(correctAns)}</strong></p>` : ''}
            ${item.explanation ? `<p style="font-size:0.82rem; color:var(--muted); margin-top:6px;"><i class="fa-solid fa-lightbulb"></i> ${this.escapeHtml(item.explanation)}</p>` : ''}
          </div>
        `;
      })
      .join('');
  },

  // ---------------- REAL-TIME LIVE QUIZ ARENA ----------------
  quickHostLive(quizId) {
    if (!this.user) {
      this.toast('Please login first to host a live quiz!', 'warning');
      this.navigate('login');
      return;
    }
    this.navigate('live');
    document.getElementById('live-host-quiz').value = quizId;
    this.createLiveRoom();
  },

  createLiveRoom() {
    if (!this.user) {
      this.toast('Please login first to host a live quiz!', 'warning');
      this.navigate('login');
      return;
    }
    const quizId = document.getElementById('live-host-quiz').value;
    const questionDuration = Number(document.getElementById('live-host-duration').value) || 20;
    const hostName = this.user ? this.user.name : (document.getElementById('live-player-name').value || 'Quizzo Host');

    socket.emit('room:create', { quizId, hostName, userId: this.user?.id, questionDuration }, (res) => {
      if (res?.error) return this.toast(res.error, 'error');
      this.liveState.room = res.room;
      this.liveState.isHost = true;
      if (res.hostToken) {
        sessionStorage.setItem('quizzo_live_host', JSON.stringify({ roomCode: res.room.roomCode, hostToken: res.hostToken }));
      }
      this.toast(`Live Room ${res.room.roomCode} created! Share the code with players.`, 'success');
      this.renderLiveRoomStage();
    });
  },

  joinLiveRoom(codeOverride = null) {
    if (!this.user) {
      this.toast('Please login or register first to join a live quiz!', 'warning');
      this.navigate('login');
      return;
    }
    const roomCode = (codeOverride || document.getElementById('live-join-code').value).trim().toUpperCase();
    const playerName = (document.getElementById('live-player-name').value || this.user?.name || 'Guest Player').trim();
    if (!roomCode) return this.toast('Enter a room code', 'error');

    socket.emit('room:join', { roomCode, playerName, userId: this.user?.id }, (res) => {
      if (res?.error) return this.toast(res.error, 'error');
      this.liveState.room = res.room;
      this.liveState.isHost = false;
      this.toast(`Joined room ${res.room.roomCode}!`, 'success');
      this.renderLiveRoomStage();
    });
  },

  startLiveRoom() {
    if (!this.liveState.room) return;
    socket.emit('room:start', { roomCode: this.liveState.room.roomCode }, (res) => {
      if (res?.error) this.toast(res.error, 'error');
    });
  },

  nextLiveQuestion() {
    if (!this.liveState.room) return;
    socket.emit('room:next', { roomCode: this.liveState.room.roomCode });
  },

  leaveLiveRoom() {
    if (this.liveState.room) {
      socket.emit('room:leave', { roomCode: this.liveState.room.roomCode });
    }
    sessionStorage.removeItem('quizzo_live_host');
    this.stopLiveQuestionTimer();
    this.liveState.room = null;
    this.liveState.isHost = false;
    this.renderLiveRoomStage();
  },

  startLiveQuestionTimer(seconds) {
    this.stopLiveQuestionTimer();
    this.liveState.remainingSeconds = seconds;
    this.liveState.timerId = setInterval(() => {
      this.liveState.remainingSeconds = Math.max(0, this.liveState.remainingSeconds - 1);
      const el = document.getElementById('live-q-timer');
      if (el) el.textContent = `${this.liveState.remainingSeconds}s`;
      if (this.liveState.remainingSeconds <= 0) this.stopLiveQuestionTimer();
    }, 1000);
  },

  stopLiveQuestionTimer() {
    if (this.liveState.timerId) {
      clearInterval(this.liveState.timerId);
      this.liveState.timerId = null;
    }
  },

  submitLiveAnswer(optIdx) {
    if (this.liveState.answered || this.liveState.isHost) return;
    this.liveState.answered = true;
    this.liveState.selectedOption = optIdx;

    socket.emit(
      'room:answer',
      {
        roomCode: this.liveState.room.roomCode,
        questionIndex: this.liveState.question.index,
        optionIndex: optIdx,
      },
      (res) => {
        if (res?.received) {
          this.toast(
            res.isCorrect ? `Correct! +${res.pointsEarned} pts` : 'Wrong answer!',
            res.isCorrect ? 'success' : 'error'
          );
        }
      }
    );
    this.renderLiveRoomStage();
  },

  renderActiveRoomsList() {
    const container = document.getElementById('live-active-rooms-list');
    if (!container) return;
    if (!this.activeRooms.length) {
      container.innerHTML = '<p style="font-size:0.86rem; color:var(--muted);">No active rooms right now. Host one on the right!</p>';
      return;
    }
    container.innerHTML = this.activeRooms
      .map((r) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid var(--border); border-radius:10px; margin-bottom:8px;">
          <div>
            <strong>${this.escapeHtml(r.quizTitle)}</strong>
            <div style="font-size:0.8rem; color:var(--muted);">Code: <strong>${r.roomCode}</strong> • ${r.playerCount} Players • Host: ${this.escapeHtml(r.hostName)}</div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="app.joinLiveRoom('${r.roomCode}')">Join</button>
        </div>
      `)
      .join('');
  },

  renderLiveRoomStage() {
    const lobby = document.getElementById('live-lobby');
    const stage = document.getElementById('live-room-stage');
    const room = this.liveState.room;

    if (!room) {
      lobby.classList.remove('hidden');
      stage.classList.add('hidden');
      return;
    }

    lobby.classList.add('hidden');
    stage.classList.remove('hidden');

    document.getElementById('room-quiz-title').textContent = room.quizTitle;
    document.getElementById('room-host-name').textContent = room.hostName;
    document.getElementById('room-code-text').textContent = room.roomCode;
    document.getElementById('room-player-count').textContent = `${room.players.length} Players`;

    const badge = document.getElementById('room-status-badge');
    badge.textContent = room.status === 'waiting' ? 'Waiting Lobby' : room.status === 'finished' ? 'Quiz Finished' : `Question ${room.questionIndex + 1}/${room.totalQuestions}`;

    document.getElementById('room-start-btn').classList.toggle('hidden', !(this.liveState.isHost && room.status === 'waiting'));
    document.getElementById('room-next-btn').classList.toggle('hidden', !(this.liveState.isHost && (room.status === 'question' || room.status === 'reveal')));

    const standingsPanel = document.getElementById('room-standings-panel');
    if (standingsPanel) {
      standingsPanel.classList.toggle('hidden', !this.liveState.isHost && room.status !== 'waiting');
    }

    // Standings sidebar
    document.getElementById('room-players-list').innerHTML = room.players.length
      ? room.players
          .map((p, idx) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid var(--border);">
              <div>
                <strong>#${idx + 1} ${this.escapeHtml(p.name)}</strong>
                <div style="font-size:0.78rem; color:var(--muted);">
                  ${p.answeredCurrent ? '<span style="color:var(--success);">● Answered</span>' : '○ Thinking...'}
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:8px;">
                <strong style="color:var(--primary);">${p.score} pts</strong>
                ${this.liveState.isHost && room.status === 'waiting' ? `<button class="btn btn-danger btn-sm" style="padding:3px 8px;" onclick="app.kickLivePlayer('${p.socketId}')" title="Remove Player">×</button>` : ''}
              </div>
            </div>
          `)
          .join('')
      : '<p style="color:var(--muted); font-size:0.9rem;">Waiting for players to join...</p>';

    const mainStage = document.getElementById('room-main-stage');
    if (room.status === 'waiting') {
      mainStage.innerHTML = `
        <div style="text-align:center; padding:30px 10px;">
          <i class="fa-solid fa-users-viewfinder" style="font-size:3rem; color:var(--primary); margin-bottom:14px;"></i>
          <h2>Waiting for Host to Start</h2>
          <p style="color:var(--muted); margin:8px 0 20px;">Share Room Code <strong>${room.roomCode}</strong> with participants. Joined players appear live on the right.</p>
          <div style="display:flex; flex-wrap:wrap; gap:10px; justify-content:center;">
            ${room.players.map((p) => `<span class="player-chip"><i class="fa-solid fa-user"></i> ${this.escapeHtml(p.name)}</span>`).join('')}
          </div>
        </div>
      `;
    } else if (room.status === 'question' && this.liveState.question) {
      const q = this.liveState.question;
      const letters = ['A', 'B', 'C', 'D'];
      mainStage.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
          <span class="badge badge-primary">Question ${q.index + 1} of ${q.total}</span>
          <span class="timer-pill"><i class="fa-solid fa-stopwatch"></i> <span id="live-q-timer">${this.liveState.remainingSeconds}s</span></span>
        </div>
        <h2 style="margin-bottom:16px;">${this.escapeHtml(q.text)}</h2>
        ${this.liveState.isHost ? '<p style="color:var(--muted); margin-bottom:12px;"><i class="fa-solid fa-eye"></i> Host Mode: Players are answering live on their screens.</p>' : ''}
        <div class="options-list">
          ${q.options
            .map(
              (opt, i) => `
              <button class="option-btn ${this.liveState.selectedOption === i ? 'selected' : ''}"
                ${this.liveState.answered || this.liveState.isHost ? 'disabled' : ''}
                onclick="app.submitLiveAnswer(${i})">
                <span class="badge badge-primary">${letters[i] || i + 1}</span>
                <span>${this.escapeHtml(opt)}</span>
              </button>
            `
            )
            .join('')}
        </div>
      `;
    }
  },

  renderLiveReveal(correctIndex, explanation) {
    const mainStage = document.getElementById('room-main-stage');
    const q = this.liveState.question;
    if (!q) return;
    const letters = ['A', 'B', 'C', 'D'];
    mainStage.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
        <span class="badge badge-success">Answer Revealed</span>
        <span style="color:var(--muted); font-size:0.86rem;">Next question starting shortly...</span>
      </div>
      <h2 style="margin-bottom:16px;">${this.escapeHtml(q.text)}</h2>
      <div class="options-list">
        ${q.options
          .map((opt, i) => {
            let cls = '';
            if (i === correctIndex) cls = 'correct';
            else if (this.liveState.selectedOption === i) cls = 'wrong';
            return `
              <button class="option-btn ${cls}" disabled>
                <span class="badge badge-primary">${letters[i] || i + 1}</span>
                <span>${this.escapeHtml(opt)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
      ${explanation ? `<div style="margin-top:16px; padding:12px; background:#f8fafc; border-radius:10px; font-size:0.9rem;"><i class="fa-solid fa-lightbulb" style="color:#eab308;"></i> ${this.escapeHtml(explanation)}</div>` : ''}
    `;
  },

  renderLiveFinished(results) {
    this.launchConfetti();
    const mainStage = document.getElementById('room-main-stage');
    const top3 = results.slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    mainStage.innerHTML = `
      <div style="text-align:center;">
        <span class="badge badge-success">Live Quiz Completed!</span>
        <h2 style="margin-top:8px;">Final Podium</h2>
        <div class="podium">
          ${top3
            .map(
              (r, i) => `
              <div class="podium-card ${i === 0 ? 'first' : ''}">
                <div style="font-size:2rem;">${medals[i]}</div>
                <h3>${this.escapeHtml(r.userName)}</h3>
                <p style="color:var(--primary); font-weight:800; font-size:1.2rem;">${r.score} pts</p>
                <small style="color:var(--muted);">${r.correctCount}/${r.totalQuestions} correct (${r.percentage}%)</small>
              </div>
            `
            )
            .join('')}
        </div>
        <div style="display:flex; justify-content:center; gap:10px;">
          <button class="btn btn-primary" onclick="app.leaveLiveRoom()">Back to Live Lobby</button>
          <button class="btn btn-secondary" onclick="app.navigate('leaderboard')">Global Leaderboard</button>
        </div>
      </div>
    `;
  },

  // ---------------- LEADERBOARD & RESULTS ----------------
  async loadLeaderboard() {
    const quizId = document.getElementById('leaderboard-quiz-filter').value;
    const { leaderboard } = await this.api(`/api/leaderboard${quizId ? `?quizId=${quizId}` : ''}`);
    const tbody = document.getElementById('full-leaderboard-body');
    if (!leaderboard.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No rankings yet.</td></tr>';
      return;
    }
    tbody.innerHTML = leaderboard
      .map((row) => {
        const medal = row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;
        return `
          <tr>
            <td><strong>${medal}</strong></td>
            <td><strong>${this.escapeHtml(row.name)}</strong></td>
            <td>${this.escapeHtml(row.course)}</td>
            <td><strong style="color:var(--primary);">${row.bestScore}</strong></td>
            <td><span class="badge badge-success">${row.avgPercentage}%</span></td>
            <td>${row.attemptsCount}</td>
            <td>${this.escapeHtml(row.lastQuizTitle)}</td>
          </tr>
        `;
      })
      .join('');
  },

  async loadResults(mode = 'all') {
    const query = mode === 'mine' && this.user ? `?userId=${this.user.id}` : '';
    const { attempts } = await this.api(`/api/attempts${query}`);
    this.lastAttemptsList = attempts;
    const tbody = document.getElementById('results-table-body');
    if (!attempts.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No quiz attempts found.</td></tr>';
      return;
    }
    tbody.innerHTML = attempts
      .map(
        (a) => `
        <tr>
          <td><strong>${this.escapeHtml(a.userName)}</strong></td>
          <td>${this.escapeHtml(a.quizTitle)}</td>
          <td><span class="badge badge-primary">${this.escapeHtml(a.category)}</span></td>
          <td><span class="badge ${a.mode === 'live' ? 'badge-primary' : 'badge-warning'}">${a.mode.toUpperCase()}</span></td>
          <td><strong>${a.score}</strong></td>
          <td>${a.correctCount}/${a.totalQuestions}</td>
          <td><span class="badge ${a.percentage >= 70 ? 'badge-success' : 'badge-danger'}">${a.percentage}%</span></td>
          <td>${new Date(a.createdAt).toLocaleString()}</td>
        </tr>
      `
      )
      .join('');
  },

  exportResultsCSV() {
    if (!this.user) {
      this.toast('Login required to export results!', 'error');
      this.navigate('login');
      return;
    }
    const rows = this.lastAttemptsList || [];
    if (!rows.length) return this.toast('No results to export', 'warning');
    const headers = ['Player', 'Quiz', 'Category', 'Mode', 'Score', 'Correct', 'Total', 'Accuracy%', 'Date'];
    const csvLines = [headers.join(',')];
    for (const a of rows) {
      const vals = [
        `"${String(a.userName).replace(/"/g, '""')}"`,
        `"${String(a.quizTitle).replace(/"/g, '""')}"`,
        `"${String(a.category).replace(/"/g, '""')}"`,
        a.mode,
        a.score,
        a.correctCount,
        a.totalQuestions,
        a.percentage,
        `"${new Date(a.createdAt).toLocaleString()}"`,
      ];
      csvLines.push(vals.join(','));
    }
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `quizzo-results-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.toast('Results exported as CSV!', 'success');
  },

  // ---------------- QUIZ BUILDER (CREATE / EDIT / DELETE) ----------------
  openCreateQuiz() {
    document.getElementById('cq-edit-id').value = '';
    document.getElementById('cq-heading').innerHTML = '<i class="fa-solid fa-plus-circle" style="color:var(--primary);"></i> Create New Quiz';
    document.getElementById('cq-cancel-edit-btn').classList.add('hidden');
    document.getElementById('create-quiz-form').reset();
    document.getElementById('cq-questions-container').innerHTML = '';
    this.addQuestionBuilderRow();
    this.addQuestionBuilderRow();
    this.navigate('create');
  },

  async editQuiz(quizId) {
    try {
      const { quiz } = await this.api(`/api/quizzes/${quizId}?includeAnswers=1`);
      document.getElementById('cq-edit-id').value = quiz.id;
      document.getElementById('cq-heading').innerHTML = '<i class="fa-solid fa-pen" style="color:var(--primary);"></i> Edit Quiz';
      document.getElementById('cq-cancel-edit-btn').classList.remove('hidden');
      document.getElementById('cq-title').value = quiz.title;
      document.getElementById('cq-category').value = quiz.category;
      document.getElementById('cq-difficulty').value = quiz.difficulty;
      document.getElementById('cq-duration').value = quiz.durationSeconds;
      document.getElementById('cq-description').value = quiz.description || '';
      document.getElementById('cq-questions-container').innerHTML = '';
      for (const q of quiz.questions) {
        this.addQuestionBuilderRow(q);
      }
      this.navigate('create');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  async deleteQuiz(quizId) {
    if (!confirm('Are you sure you want to delete this quiz?')) return;
    try {
      await this.api(`/api/quizzes/${quizId}`, { method: 'DELETE' });
      const { quizzes } = await this.api('/api/quizzes');
      this.quizzes = quizzes;
      this.populateQuizFilters();
      this.renderQuizzes();
      this.toast('Quiz deleted.', 'success');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  addQuestionBuilderRow(prefill = null) {
    const container = document.getElementById('cq-questions-container');
    const idx = container.children.length + 1;
    const row = document.createElement('div');
    row.className = 'cq-row';
    row.style.cssText = 'border:1px solid var(--border); border-radius:14px; padding:16px; margin-bottom:14px; background:var(--bg);';
    row.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong>Question #${idx}</strong>
        <button type="button" class="btn btn-danger btn-sm" onclick="this.closest('.cq-row').remove()">Remove</button>
      </div>
      <div class="form-group">
        <div class="input-icon"><input type="text" class="cq-text" placeholder="Enter question text" value="${this.escapeHtml(prefill?.text || '')}" required /></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:10px;">
        <div class="input-icon"><input type="text" class="cq-opt0" placeholder="Option A" value="${this.escapeHtml(prefill?.options?.[0] || '')}" required /></div>
        <div class="input-icon"><input type="text" class="cq-opt1" placeholder="Option B" value="${this.escapeHtml(prefill?.options?.[1] || '')}" required /></div>
        <div class="input-icon"><input type="text" class="cq-opt2" placeholder="Option C" value="${this.escapeHtml(prefill?.options?.[2] || '')}" required /></div>
        <div class="input-icon"><input type="text" class="cq-opt3" placeholder="Option D" value="${this.escapeHtml(prefill?.options?.[3] || '')}" required /></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 2fr; gap:10px;">
        <div class="input-icon">
          <select class="cq-correct">
            <option value="0" ${prefill?.correctIndex === 0 ? 'selected' : ''}>Correct: Option A</option>
            <option value="1" ${prefill?.correctIndex === 1 ? 'selected' : ''}>Correct: Option B</option>
            <option value="2" ${prefill?.correctIndex === 2 ? 'selected' : ''}>Correct: Option C</option>
            <option value="3" ${prefill?.correctIndex === 3 ? 'selected' : ''}>Correct: Option D</option>
          </select>
        </div>
        <div class="input-icon"><input type="text" class="cq-exp" placeholder="Explanation (optional)" value="${this.escapeHtml(prefill?.explanation || '')}" /></div>
      </div>
    `;
    container.appendChild(row);
  },

  async handleCreateQuiz() {
    const rows = Array.from(document.querySelectorAll('.cq-row'));
    if (!rows.length) return this.toast('Add at least one question', 'error');

    const editId = document.getElementById('cq-edit-id').value;
    const questions = rows.map((row) => ({
      text: row.querySelector('.cq-text').value,
      options: [
        row.querySelector('.cq-opt0').value,
        row.querySelector('.cq-opt1').value,
        row.querySelector('.cq-opt2').value,
        row.querySelector('.cq-opt3').value,
      ],
      correctIndex: Number(row.querySelector('.cq-correct').value),
      explanation: row.querySelector('.cq-exp').value,
    }));

    const payload = {
      title: document.getElementById('cq-title').value,
      category: document.getElementById('cq-category').value,
      difficulty: document.getElementById('cq-difficulty').value,
      durationSeconds: Number(document.getElementById('cq-duration').value),
      description: document.getElementById('cq-description').value,
      questions,
    };

    try {
      if (editId) {
        await this.api(`/api/quizzes/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        this.toast('Quiz updated!', 'success');
      } else {
        await this.api('/api/quizzes', { method: 'POST', body: JSON.stringify(payload) });
        this.toast('Quiz published and synced in real time!', 'success');
      }
      const { quizzes } = await this.api('/api/quizzes');
      this.quizzes = quizzes;
      this.populateQuizFilters();
      this.openCreateQuiz();
      this.navigate('quizzes');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  // ---------------- ADMIN CONDUCT PANEL ----------------
  async renderAdminPanel() {
    if (!this.user || this.user.role !== 'admin') {
      this.toast('Admin access required', 'error');
      this.navigate('dashboard');
      return;
    }
    try {
      const data = await this.api('/api/admin/overview');
      document.getElementById('adm-rooms-count').textContent = data.activeRooms.length;
      document.getElementById('adm-students-count').textContent = data.students.length;
      document.getElementById('adm-quizzes-count').textContent = data.stats.totalQuizzes;
      document.getElementById('adm-attempts-count').textContent = data.stats.totalAttempts;
      document.getElementById('adm-questions-count').textContent = data.stats.totalQuestions ?? 0;
      document.getElementById('adm-topscore-count').textContent = data.stats.topScore ?? 0;

      const admLbBody = document.getElementById('adm-leaderboard-body');
      if (admLbBody) {
        const lb = data.leaderboard || [];
        admLbBody.innerHTML = lb.length
          ? lb
              .map((row) => {
                const medal = row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;
                return `
                  <tr>
                    <td><strong>${medal}</strong></td>
                    <td><strong>${this.escapeHtml(row.name)}</strong></td>
                    <td>${this.escapeHtml(row.course)}</td>
                    <td><strong style="color:var(--primary);">${row.bestScore}</strong></td>
                    <td><span class="badge badge-success">${row.avgPercentage}%</span></td>
                    <td>${row.attemptsCount}</td>
                    <td>${this.escapeHtml(row.lastQuizTitle)}</td>
                  </tr>
                `;
              })
              .join('')
          : '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No rankings yet.</td></tr>';
      }

      const roomsBody = document.getElementById('adm-rooms-body');
      roomsBody.innerHTML = data.activeRooms.length
        ? data.activeRooms
            .map(
              (r) => `
            <tr>
              <td><strong style="letter-spacing:1px;">${this.escapeHtml(r.roomCode)}</strong></td>
              <td>${this.escapeHtml(r.quizTitle)}</td>
              <td>${this.escapeHtml(r.hostName)}</td>
              <td>${r.playerCount}</td>
              <td><span class="badge badge-primary">${this.escapeHtml(r.status)}</span></td>
              <td>
                <button class="btn btn-danger btn-sm" onclick="app.adminCloseRoom('${r.roomCode}')">End Room</button>
              </td>
            </tr>
          `
            )
            .join('')
        : '<tr><td colspan="6" style="text-align:center;color:var(--muted);">No live rooms active right now.</td></tr>';

      const quizzesBody = document.getElementById('adm-quizzes-body');
      quizzesBody.innerHTML = this.quizzes
        .map(
          (q) => `
        <tr>
          <td><strong>${this.escapeHtml(q.title)}</strong></td>
          <td><span class="badge badge-primary">${this.escapeHtml(q.category)}</span></td>
          <td>${q.questionCount} Qs</td>
          <td>${Math.round(q.durationSeconds / 60)} min</td>
          <td style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-secondary btn-sm" onclick="app.quickHostLive('${q.id}')"><i class="fa-solid fa-bolt"></i> Host Live</button>
            <button class="btn btn-outline btn-sm" onclick="app.editQuiz('${q.id}')"><i class="fa-solid fa-pen"></i> Edit</button>
            <button class="btn btn-danger btn-sm" onclick="app.deleteQuiz('${q.id}')"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `
        )
        .join('');

      const studentsBody = document.getElementById('adm-students-body');
      studentsBody.innerHTML = data.students
        .map(
          (s) => `
        <tr>
          <td><strong>${this.escapeHtml(s.name)}</strong></td>
          <td>${this.escapeHtml(s.email)}</td>
          <td>${this.escapeHtml(s.phone || '-')}</td>
          <td>${this.escapeHtml(s.course || '-')}</td>
          <td><span class="badge ${s.role === 'admin' ? 'badge-primary' : 'badge-success'}">${this.escapeHtml(s.role)}</span></td>
          <td>${s.attemptsCount}</td>
          <td><strong>${s.bestScore}</strong></td>
        </tr>
      `
        )
        .join('');
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  async adminCloseRoom(roomCode) {
    try {
      await this.api(`/api/admin/rooms/${roomCode}/close`, { method: 'POST' });
      this.toast(`Room ${roomCode} closed.`, 'success');
      this.renderAdminPanel();
    } catch (err) {
      this.toast(err.message, 'error');
    }
  },

  kickLivePlayer(targetSocketId) {
    if (!this.liveState.room || !this.liveState.isHost) return;
    socket.emit('room:kick', { roomCode: this.liveState.room.roomCode, targetSocketId });
  },

  renderProfile() {
    const guestMsg = document.getElementById('profile-guest-msg');
    const form = document.getElementById('profile-form');
    if (!this.user) {
      guestMsg.classList.remove('hidden');
      form.classList.add('hidden');
      return;
    }
    guestMsg.classList.add('hidden');
    form.classList.remove('hidden');
    document.getElementById('prof-name').value = this.user.name || '';
    document.getElementById('prof-email').value = this.user.email || '';
    document.getElementById('prof-phone').value = this.user.phone || '';
    document.getElementById('prof-course').value = this.user.course || '';
  },
};

document.addEventListener('DOMContentLoaded', () => app.init());
