const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const {
  hashPassword,
  verifyPassword,
  isStrongPassword,
  seedUsers,
  seedQuizzes,
  seedAttempts,
  seedNotifications,
} = require('../data/seed');

const DB_PATH = path.join(__dirname, '..', 'data', 'quizzo.db');
const TOKEN_SECRET = process.env.JWT_SECRET || 'quizzo-prod-secret-change-in-env';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

class Store {
  constructor() {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(DB_PATH);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
    this.seedIfEmpty();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT DEFAULT '',
        course TEXT DEFAULT 'General',
        role TEXT NOT NULL DEFAULT 'student',
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL DEFAULT 180,
        description TEXT DEFAULT '',
        scheduled_date TEXT DEFAULT 'Available Now',
        created_by TEXT DEFAULT 'u-admin',
        questions_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_name TEXT NOT NULL,
        quiz_id TEXT NOT NULL,
        quiz_title TEXT NOT NULL,
        category TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'solo',
        score INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        total_questions INTEGER NOT NULL DEFAULT 0,
        percentage INTEGER NOT NULL DEFAULT 0,
        time_taken_seconds INTEGER NOT NULL DEFAULT 0,
        answers_json TEXT DEFAULT '[]',
        room_code TEXT,
        violations INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        type TEXT DEFAULT 'info',
        created_at TEXT NOT NULL
      );
    `);

    try {
      this.db.exec('ALTER TABLE attempts ADD COLUMN violations INTEGER NOT NULL DEFAULT 0;');
    } catch {}
  }

  seedIfEmpty() {
    const count = this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    if (count > 0) return;

    const insertUser = this.db.prepare(`
      INSERT INTO users (id, name, email, phone, course, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of seedUsers) {
      insertUser.run(u.id, u.name, u.email.toLowerCase(), u.phone, u.course, u.role, u.passwordHash, u.createdAt);
    }

    const insertQuiz = this.db.prepare(`
      INSERT INTO quizzes (id, title, category, difficulty, duration_seconds, description, scheduled_date, created_by, questions_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const q of seedQuizzes) {
      insertQuiz.run(
        q.id,
        q.title,
        q.category,
        q.difficulty,
        q.durationSeconds,
        q.description,
        q.scheduledDate,
        q.createdBy,
        JSON.stringify(q.questions),
        new Date().toISOString()
      );
    }

    const insertAttempt = this.db.prepare(`
      INSERT INTO attempts (id, user_id, user_name, quiz_id, quiz_title, category, mode, score, correct_count, total_questions, percentage, time_taken_seconds, answers_json, room_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of seedAttempts) {
      insertAttempt.run(
        a.id,
        a.userId,
        a.userName,
        a.quizId,
        a.quizTitle,
        a.category,
        a.mode,
        a.score,
        a.correctCount,
        a.totalQuestions,
        a.percentage,
        a.timeTakenSeconds,
        JSON.stringify(a.answers || []),
        null,
        a.createdAt
      );
    }

    const insertNote = this.db.prepare(`
      INSERT INTO notifications (id, title, message, type, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const n of seedNotifications) {
      insertNote.run(n.id, n.title, n.message, n.type, n.createdAt);
    }
  }

  mapUserRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      course: row.course,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  mapQuizRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      category: row.category,
      difficulty: row.difficulty,
      durationSeconds: row.duration_seconds,
      description: row.description,
      scheduledDate: row.scheduled_date,
      createdBy: row.created_by,
      questions: JSON.parse(row.questions_json || '[]'),
      createdAt: row.created_at,
    };
  }

  mapAttemptRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      userName: row.user_name,
      quizId: row.quiz_id,
      quizTitle: row.quiz_title,
      category: row.category,
      mode: row.mode,
      score: row.score,
      correctCount: row.correct_count,
      totalQuestions: row.total_questions,
      percentage: row.percentage,
      timeTakenSeconds: row.time_taken_seconds,
      answers: JSON.parse(row.answers_json || '[]'),
      roomCode: row.room_code,
      violations: row.violations || 0,
      createdAt: row.created_at,
    };
  }

  // ---------------- AUTH & PERSISTENT HMAC TOKENS ----------------

  registerUser({ name, email, phone, course, password }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!name || !normalizedEmail || !password) {
      throw new Error('Name, email, and password are required.');
    }
    if (!isStrongPassword(password)) {
      throw new Error('Password must be 8+ chars with uppercase, lowercase, number, and symbol (e.g. Rahul@123).');
    }
    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      throw new Error('An account with this email already exists.');
    }
    const id = 'u-' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    // Always register public users as 'student' for security
    this.db.prepare(`
      INSERT INTO users (id, name, email, phone, course, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, 'student', ?, ?)
    `).run(id, String(name).trim(), normalizedEmail, String(phone || '').trim(), String(course || 'General').trim(), hashPassword(password), createdAt);

    this.addNotification({
      title: 'New Participant Joined',
      message: `${String(name).trim()} registered for Quizzo.`,
      type: 'info',
    });

    return this.mapUserRow(this.db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  }

  authenticateUser(email, password) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
    if (!row || !verifyPassword(password, row.password_hash)) {
      return null;
    }
    return this.mapUserRow(row);
  }

  getUserByEmail(email) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
    return this.mapUserRow(row);
  }

  resetPasswordByEmail(email, newPassword) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || !newPassword) {
      throw new Error('Email and new password are required.');
    }
    if (!isStrongPassword(newPassword)) {
      throw new Error('New password must be 8+ chars with uppercase, lowercase, number, and symbol.');
    }
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
    if (!row) {
      throw new Error('Account not found.');
    }
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), row.id);
    return true;
  }

  resetPassword({ email, phone, newPassword }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();
    if (!normalizedEmail || !cleanPhone || !newPassword) {
      throw new Error('Email, registered mobile number, and new password are required.');
    }
    if (!isStrongPassword(newPassword)) {
      throw new Error('New password must be 8+ chars with uppercase, lowercase, number, and symbol.');
    }
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
    if (!row || row.phone !== cleanPhone) {
      throw new Error('Email or registered mobile number did not match.');
    }
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), row.id);
    return true;
  }

  createSession(user) {
    const payload = Buffer.from(
      JSON.stringify({ uid: user.id, role: user.role, exp: Date.now() + TOKEN_TTL_MS })
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  getUserByToken(token) {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.uid || Date.now() > data.exp) return null;
      const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(data.uid);
      return this.mapUserRow(row);
    } catch {
      return null;
    }
  }

  deleteSession() {
    // Stateless signed token; client discards token on logout
  }

  updateUser(userId, updates) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!row) return null;
    const name = updates.name ? String(updates.name).trim() : row.name;
    const phone = updates.phone !== undefined ? String(updates.phone).trim() : row.phone;
    const course = updates.course !== undefined ? String(updates.course).trim() : row.course;
    this.db.prepare('UPDATE users SET name = ?, phone = ?, course = ? WHERE id = ?').run(name, phone, course, userId);
    return this.mapUserRow(this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  }

  // ---------------- QUIZZES ----------------

  getQuizzes() {
    const rows = this.db.prepare('SELECT * FROM quizzes ORDER BY created_at DESC').all();
    return rows.map((r) => this.mapQuizRow(r));
  }

  getQuizById(id) {
    const row = this.db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id);
    return this.mapQuizRow(row);
  }

  createQuiz({ title, category, difficulty, durationSeconds, description, questions, createdBy }) {
    if (!title || !Array.isArray(questions) || questions.length === 0) {
      throw new Error('Quiz title and at least one question are required.');
    }
    const id = 'q-' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    const normalizedQuestions = questions.map((q, idx) => ({
      id: `q-${Date.now()}-${idx}`,
      text: String(q.text).trim(),
      options: q.options.map((o) => String(o).trim()),
      correctIndex: Number(q.correctIndex) || 0,
      explanation: String(q.explanation || '').trim(),
    }));

    this.db.prepare(`
      INSERT INTO quizzes (id, title, category, difficulty, duration_seconds, description, scheduled_date, created_by, questions_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'Available Now', ?, ?, ?)
    `).run(
      id,
      String(title).trim(),
      String(category || 'General').trim(),
      String(difficulty || 'Beginner').trim(),
      Math.max(30, Number(durationSeconds) || 180),
      String(description || 'Custom Quizzo challenge').trim(),
      createdBy || 'u-admin',
      JSON.stringify(normalizedQuestions),
      createdAt
    );

    this.addNotification({
      title: 'New Quiz Published',
      message: `${String(title).trim()} (${normalizedQuestions.length} questions) is now available.`,
      type: 'quiz',
    });

    return this.getQuizById(id);
  }

  updateQuiz(id, { title, category, difficulty, durationSeconds, description, questions }) {
    const existing = this.getQuizById(id);
    if (!existing) throw new Error('Quiz not found.');
    if (!title || !Array.isArray(questions) || questions.length === 0) {
      throw new Error('Quiz title and at least one question are required.');
    }
    const normalizedQuestions = questions.map((q, idx) => ({
      id: q.id || `q-${Date.now()}-${idx}`,
      text: String(q.text).trim(),
      options: q.options.map((o) => String(o).trim()),
      correctIndex: Number(q.correctIndex) || 0,
      explanation: String(q.explanation || '').trim(),
    }));

    this.db.prepare(`
      UPDATE quizzes
      SET title = ?, category = ?, difficulty = ?, duration_seconds = ?, description = ?, questions_json = ?
      WHERE id = ?
    `).run(
      String(title).trim(),
      String(category || 'General').trim(),
      String(difficulty || 'Beginner').trim(),
      Math.max(30, Number(durationSeconds) || 180),
      String(description || '').trim(),
      JSON.stringify(normalizedQuestions),
      id
    );

    return this.getQuizById(id);
  }

  deleteQuiz(id) {
    const res = this.db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ---------------- ATTEMPTS & ANALYTICS ----------------

  recordAttempt(attemptInput) {
    const id = 'att-' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    const score = Number(attemptInput.score) || 0;
    const percentage = Number(attemptInput.percentage) || 0;

    this.db.prepare(`
      INSERT INTO attempts (id, user_id, user_name, quiz_id, quiz_title, category, mode, score, correct_count, total_questions, percentage, time_taken_seconds, answers_json, room_code, violations, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      attemptInput.userId || null,
      attemptInput.userName || 'Guest Player',
      attemptInput.quizId,
      attemptInput.quizTitle,
      attemptInput.category || 'General',
      attemptInput.mode || 'solo',
      score,
      Number(attemptInput.correctCount) || 0,
      Number(attemptInput.totalQuestions) || 0,
      percentage,
      Number(attemptInput.timeTakenSeconds) || 0,
      JSON.stringify(Array.isArray(attemptInput.answers) ? attemptInput.answers : []),
      attemptInput.roomCode || null,
      Number(attemptInput.violations) || 0,
      createdAt
    );

    this.addNotification({
      title: attemptInput.mode === 'live' ? 'Live Quiz Completed' : 'Quiz Submitted',
      message: `${attemptInput.userName || 'Guest Player'} scored ${score} pts (${percentage}%) in ${attemptInput.quizTitle}.`,
      type: percentage >= 80 ? 'trophy' : 'info',
    });

    return this.mapAttemptRow(this.db.prepare('SELECT * FROM attempts WHERE id = ?').get(id));
  }

  getAttempts({ userId, quizId } = {}) {
    let sql = 'SELECT * FROM attempts WHERE 1=1';
    const params = [];
    if (userId) {
      sql += ' AND user_id = ?';
      params.push(userId);
    }
    if (quizId) {
      sql += ' AND quiz_id = ?';
      params.push(quizId);
    }
    sql += ' ORDER BY created_at DESC';
    return this.db.prepare(sql).all(...params).map((r) => this.mapAttemptRow(r));
  }

  addNotification({ title, message, type = 'info' }) {
    const id = 'n-' + crypto.randomUUID().slice(0, 8);
    const createdAt = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO notifications (id, title, message, type, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, title, message, type, createdAt);

    // Keep latest 30
    this.db.exec(`
      DELETE FROM notifications WHERE id NOT IN (
        SELECT id FROM notifications ORDER BY created_at DESC LIMIT 30
      )
    `);
    return { id, title, message, type, createdAt };
  }

  getNotifications() {
    return this.db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30').all().map((r) => ({
      id: r.id,
      title: r.title,
      message: r.message,
      type: r.type,
      createdAt: r.created_at,
    }));
  }

  getLeaderboard(quizId = null) {
    const attempts = this.getAttempts({ quizId });
    const users = this.db.prepare('SELECT id, course FROM users').all();
    const userCourseMap = new Map(users.map((u) => [u.id, u.course]));

    const byPlayer = new Map();
    for (const att of attempts) {
      const key = att.userId || `guest:${att.userName}`;
      const existing = byPlayer.get(key) || {
        key,
        userId: att.userId,
        name: att.userName,
        bestScore: 0,
        totalScore: 0,
        attemptsCount: 0,
        totalPercentage: 0,
        lastQuizTitle: att.quizTitle,
        lastPlayedAt: att.createdAt,
      };
      existing.bestScore = Math.max(existing.bestScore, att.score);
      existing.totalScore += att.score;
      existing.attemptsCount += 1;
      existing.totalPercentage += att.percentage;
      if (new Date(att.createdAt) >= new Date(existing.lastPlayedAt)) {
        existing.lastQuizTitle = att.quizTitle;
        existing.lastPlayedAt = att.createdAt;
      }
      byPlayer.set(key, existing);
    }

    const list = Array.from(byPlayer.values()).map((entry) => ({
      ...entry,
      course: entry.userId ? (userCourseMap.get(entry.userId) || 'Student') : 'Guest',
      avgPercentage: Math.round(entry.totalPercentage / entry.attemptsCount),
    }));

    list.sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
      return b.totalScore - a.totalScore;
    });

    return list.map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));
  }

  getStudentsSummary() {
    const users = this.db.prepare('SELECT id, name, email, phone, course, role, created_at FROM users ORDER BY created_at DESC').all();
    const attempts = this.getAttempts();
    return users.map((u) => {
      const userAtts = attempts.filter((a) => a.userId === u.id);
      const bestScore = userAtts.reduce((m, a) => Math.max(m, a.score), 0);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        course: u.course,
        role: u.role,
        attemptsCount: userAtts.length,
        bestScore,
        createdAt: u.created_at,
      };
    });
  }

  getStats(activeRoomsCount = 0) {
    const quizzes = this.getQuizzes();
    const totalQuizzes = quizzes.length;
    const totalQuestions = quizzes.reduce((sum, q) => sum + q.questions.length, 0);
    const totalParticipants = this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    const topScore = this.db.prepare('SELECT COALESCE(MAX(score), 0) AS m FROM attempts').get().m;
    const totalAttempts = this.db.prepare('SELECT COUNT(*) AS cnt FROM attempts').get().cnt;
    return {
      totalQuizzes,
      totalParticipants,
      totalQuestions,
      topScore,
      totalAttempts,
      activeRoomsCount,
    };
  }
}

module.exports = new Store();
