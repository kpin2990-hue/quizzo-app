const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const store = require('./lib/store');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Basic Security Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Lightweight In-Memory Rate Limiter for Auth Endpoints
const rateHits = new Map();
function authRateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute
  const maxRequests = 25;

  const entry = rateHits.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateHits.set(ip, entry);

  if (entry.count > maxRequests) {
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  }
  next();
}

// Auth middleware helpers
function getAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  return store.getUserByToken(token);
}

function requireAuth(req, res, next) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Login required.' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Login required.' });
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin/Host permission required.' });
  }
  req.user = user;
  next();
}

// Real-Time OTP Store (5-minute expiry)
const otpStore = new Map();

// ---------------- LIVE ROOMS STATE ----------------
const liveRooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return liveRooms.has(code) ? generateRoomCode() : code;
}

function getPublicRoomsList() {
  const list = [];
  for (const room of liveRooms.values()) {
    if (room.status === 'waiting' || room.status === 'question' || room.status === 'reveal') {
      list.push({
        roomCode: room.roomCode,
        quizId: room.quizId,
        quizTitle: room.quizTitle,
        category: room.category,
        hostName: room.hostName,
        status: room.status,
        playerCount: room.players.size,
        totalQuestions: room.quiz.questions.length,
        currentQuestion: room.questionIndex + 1,
      });
    }
  }
  return list;
}

function serializeRoom(room) {
  const players = Array.from(room.players.values())
    .map((p) => ({
      socketId: p.socketId,
      userId: p.userId,
      name: p.name,
      score: p.score,
      correctCount: p.correctCount,
      streak: p.streak,
      answeredCurrent: p.answeredCurrent,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    roomCode: room.roomCode,
    quizId: room.quizId,
    quizTitle: room.quizTitle,
    category: room.category,
    hostSocketId: room.hostSocketId,
    hostName: room.hostName,
    status: room.status,
    questionIndex: room.questionIndex,
    totalQuestions: room.quiz.questions.length,
    questionDuration: room.questionDuration,
    players,
  };
}

function broadcastGlobalUpdates() {
  io.emit('stats:update', store.getStats(liveRooms.size));
  io.emit('leaderboard:update', store.getLeaderboard());
  io.emit('notifications:update', store.getNotifications());
  io.emit('rooms:list', getPublicRoomsList());
}

function clearRoomTimers(room) {
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
  if (room.revealTimer) {
    clearTimeout(room.revealTimer);
    room.revealTimer = null;
  }
}

function sendNextQuestion(room) {
  clearRoomTimers(room);
  room.questionIndex += 1;

  if (room.questionIndex >= room.quiz.questions.length) {
    finishLiveRoom(room);
    return;
  }

  room.status = 'question';
  room.questionStartTime = Date.now();
  for (const player of room.players.values()) {
    player.answeredCurrent = false;
  }

  const q = room.quiz.questions[room.questionIndex];
  io.to(room.roomCode).emit('room:question', {
    room: serializeRoom(room),
    question: {
      index: room.questionIndex,
      total: room.quiz.questions.length,
      text: q.text,
      options: q.options,
      duration: room.questionDuration,
    },
  });

  room.timer = setTimeout(() => {
    revealQuestionAnswer(room);
  }, room.questionDuration * 1000);
}

function revealQuestionAnswer(room) {
  if (room.status !== 'question') return;
  clearRoomTimers(room);
  room.status = 'reveal';

  const q = room.quiz.questions[room.questionIndex];
  for (const player of room.players.values()) {
    if (!player.answeredCurrent) {
      player.answers[room.questionIndex] = -1;
      player.streak = 0;
    }
  }

  io.to(room.roomCode).emit('room:reveal', {
    room: serializeRoom(room),
    questionIndex: room.questionIndex,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
  });

  room.revealTimer = setTimeout(() => {
    sendNextQuestion(room);
  }, 4000);
}

function finishLiveRoom(room) {
  clearRoomTimers(room);
  room.status = 'finished';

  const totalQuestions = room.quiz.questions.length;
  const results = [];

  for (const player of room.players.values()) {
    const percentage = totalQuestions > 0 ? Math.round((player.correctCount / totalQuestions) * 100) : 0;
    const attempt = store.recordAttempt({
      userId: player.userId || null,
      userName: player.name,
      quizId: room.quizId,
      quizTitle: room.quizTitle,
      category: room.category,
      mode: 'live',
      score: player.score,
      correctCount: player.correctCount,
      totalQuestions,
      percentage,
      timeTakenSeconds: totalQuestions * room.questionDuration,
      answers: player.answers,
      roomCode: room.roomCode,
    });
    results.push({
      ...attempt,
      socketId: player.socketId,
    });
  }

  results.sort((a, b) => b.score - a.score);

  io.to(room.roomCode).emit('room:finished', {
    room: serializeRoom(room),
    results,
    questions: room.quiz.questions,
  });

  broadcastGlobalUpdates();
}

// ---------------- REST API ROUTES ----------------

app.post('/api/auth/register', authRateLimit, (req, res) => {
  try {
    const user = store.registerUser(req.body);
    const token = store.createSession(user);
    broadcastGlobalUpdates();
    res.status(201).json({ token, user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', authRateLimit, (req, res) => {
  const { email, password } = req.body || {};
  const user = store.authenticateUser(email, password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const token = store.createSession(user);
  res.json({ token, user });
});

app.post('/api/auth/request-otp', authRateLimit, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Email address is required.' });
  const user = store.getUserByEmail(email);
  if (!user) return res.status(404).json({ error: 'No account found with this email.' });

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  otpStore.set(email, {
    otp,
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
  });

  // Broadcast real-time OTP delivery event (for local/live inbox without SMTP)
  io.emit('otp:dispatched', { email, otp, expiresInSeconds: 300 });

  res.json({
    ok: true,
    message: '6-digit OTP generated and sent in real time (valid for 5 minutes).',
    demoOtp: otp,
  });
});

app.post('/api/auth/reset-password-otp', authRateLimit, (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();
    const newPassword = req.body?.newPassword;

    const record = otpStore.get(email);
    if (!record) {
      return res.status(400).json({ error: 'Please request an OTP first.' });
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(email);
      return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
    }
    if (record.otp !== otp) {
      record.attempts += 1;
      if (record.attempts >= 5) otpStore.delete(email);
      return res.status(400).json({ error: 'Invalid OTP. Please check and try again.' });
    }

    store.resetPasswordByEmail(email, newPassword);
    otpStore.delete(email);
    res.json({ ok: true, message: 'OTP verified! Password updated successfully.' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/reset-password', authRateLimit, (req, res) => {
  try {
    store.resetPassword(req.body || {});
    res.json({ ok: true, message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  store.deleteSession();
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.put('/api/auth/profile', requireAuth, (req, res) => {
  const updated = store.updateUser(req.user.id, req.body || {});
  res.json({ user: updated });
});

app.get('/api/bootstrap', (req, res) => {
  const user = getAuthUser(req);
  if (!user) {
    return res.json({
      stats: { activeRoomsCount: 0 },
      leaderboard: [],
      quizzes: [],
      notifications: [],
      activeRooms: [],
    });
  }

  const isAdmin = user.role === 'admin';
  const quizzes = store.getQuizzes().map((q) => ({
    id: q.id,
    title: q.title,
    category: q.category,
    difficulty: q.difficulty,
    durationSeconds: q.durationSeconds,
    description: q.description,
    scheduledDate: q.scheduledDate,
    questionCount: q.questions.length,
  }));

  res.json({
    stats: isAdmin ? store.getStats(liveRooms.size) : { activeRoomsCount: liveRooms.size, totalQuizzes: quizzes.length },
    leaderboard: isAdmin ? store.getLeaderboard() : [],
    quizzes,
    notifications: store.getNotifications(),
    activeRooms: getPublicRoomsList(),
  });
});

app.get('/api/quizzes', requireAuth, (req, res) => {
  const quizzes = store.getQuizzes().map((q) => ({
    id: q.id,
    title: q.title,
    category: q.category,
    difficulty: q.difficulty,
    durationSeconds: q.durationSeconds,
    description: q.description,
    scheduledDate: q.scheduledDate,
    questionCount: q.questions.length,
  }));
  res.json({ quizzes });
});

app.get('/api/quizzes/:id', requireAuth, (req, res) => {
  const quiz = store.getQuizById(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const user = req.user;
  const includeAnswers = req.query.includeAnswers === '1' && user.role === 'admin';

  const sanitized = {
    id: quiz.id,
    title: quiz.title,
    category: quiz.category,
    difficulty: quiz.difficulty,
    durationSeconds: quiz.durationSeconds,
    description: quiz.description,
    questions: quiz.questions.map((q) =>
      includeAnswers
        ? q
        : {
            id: q.id,
            text: q.text,
            options: q.options,
          }
    ),
  };
  res.json({ quiz: sanitized });
});

app.post('/api/quizzes', requireAdmin, (req, res) => {
  try {
    const quiz = store.createQuiz({
      ...req.body,
      createdBy: req.user.id,
    });
    broadcastGlobalUpdates();
    io.emit('quizzes:update');
    res.status(201).json({ quiz });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/quizzes/:id', requireAdmin, (req, res) => {
  try {
    const quiz = store.updateQuiz(req.params.id, req.body || {});
    broadcastGlobalUpdates();
    io.emit('quizzes:update');
    res.json({ quiz });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/quizzes/:id', requireAdmin, (req, res) => {
  const deleted = store.deleteQuiz(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Quiz not found.' });
  broadcastGlobalUpdates();
  io.emit('quizzes:update');
  res.json({ ok: true });
});

app.post('/api/quizzes/:id/submit', requireAuth, (req, res) => {
  const quiz = store.getQuizById(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const user = req.user;
  const { answers = [], answerMap = null, timeTakenSeconds = 0, violations = 0 } = req.body || {};

  let correctCount = 0;
  const breakdown = quiz.questions.map((q, idx) => {
    let selectedIndex = -1;
    if (answerMap && typeof answerMap[q.id] === 'number') {
      selectedIndex = answerMap[q.id];
    } else if (Array.isArray(answers) && typeof answers[idx] === 'number') {
      selectedIndex = answers[idx];
    }
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) correctCount += 1;
    return {
      questionId: q.id,
      text: q.text,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const totalQuestions = quiz.questions.length;
  const percentage = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const score = Math.round((correctCount / Math.max(1, totalQuestions)) * 100);

  const attempt = store.recordAttempt({
    userId: user.id,
    userName: user.name,
    quizId: quiz.id,
    quizTitle: quiz.title,
    category: quiz.category,
    mode: 'solo',
    score,
    correctCount,
    totalQuestions,
    percentage,
    timeTakenSeconds,
    answers,
    violations,
  });

  broadcastGlobalUpdates();

  res.json({
    attempt,
    breakdown,
  });
});

app.get('/api/attempts', requireAuth, (req, res) => {
  const { quizId } = req.query;
  const userId = req.user.role === 'admin' ? req.query.userId : req.user.id;
  const attempts = store.getAttempts({ userId, quizId });
  res.json({ attempts });
});

app.get('/api/leaderboard', requireAdmin, (req, res) => {
  const { quizId } = req.query;
  res.json({ leaderboard: store.getLeaderboard(quizId || null) });
});

app.get('/api/stats', requireAdmin, (req, res) => {
  res.json({ stats: store.getStats(liveRooms.size) });
});

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  res.json({
    students: store.getStudentsSummary(),
    activeRooms: getPublicRoomsList(),
    stats: store.getStats(liveRooms.size),
    leaderboard: store.getLeaderboard(),
  });
});

app.post('/api/admin/rooms/:code/close', requireAdmin, (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const room = liveRooms.get(code);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  clearRoomTimers(room);
  io.to(code).emit('room:closed', { message: 'Room closed by Admin.' });
  liveRooms.delete(code);
  broadcastGlobalUpdates();
  res.json({ ok: true });
});

// ---------------- SOCKET.IO REAL-TIME ENGINE ----------------

io.on('connection', (socket) => {
  socket.emit('stats:update', store.getStats(liveRooms.size));
  socket.emit('rooms:list', getPublicRoomsList());

  socket.on('room:create', ({ quizId, hostName, userId, questionDuration = 20 }, cb) => {
    const quiz = store.getQuizById(quizId);
    if (!quiz) {
      return cb?.({ error: 'Selected quiz not found.' });
    }
    const roomCode = generateRoomCode();
    const hostToken = crypto.randomBytes(12).toString('hex');
    const room = {
      roomCode,
      hostToken,
      quizId: quiz.id,
      quizTitle: quiz.title,
      category: quiz.category,
      quiz,
      hostSocketId: socket.id,
      hostUserId: userId || null,
      hostName: hostName || 'Quiz Host',
      status: 'waiting',
      questionIndex: -1,
      questionDuration: Math.min(60, Math.max(10, Number(questionDuration) || 20)),
      players: new Map(),
      timer: null,
      revealTimer: null,
      questionStartTime: null,
    };

    liveRooms.set(roomCode, room);
    socket.join(roomCode);
    io.emit('rooms:list', getPublicRoomsList());
    io.emit('stats:update', store.getStats(liveRooms.size));
    cb?.({ room: serializeRoom(room), hostToken });
  });

  socket.on('room:rejoin', ({ roomCode, hostToken }, cb) => {
    const code = String(roomCode || '').trim().toUpperCase();
    const room = liveRooms.get(code);
    if (!room || !hostToken || room.hostToken !== hostToken) {
      return cb?.({ error: 'Cannot rejoin room.' });
    }
    room.hostSocketId = socket.id;
    socket.join(code);
    let currentQuestion = null;
    if (room.status === 'question' && room.questionIndex >= 0) {
      const q = room.quiz.questions[room.questionIndex];
      const elapsed = Math.floor((Date.now() - room.questionStartTime) / 1000);
      currentQuestion = {
        index: room.questionIndex,
        total: room.quiz.questions.length,
        text: q.text,
        options: q.options,
        duration: Math.max(1, room.questionDuration - elapsed),
      };
    }
    cb?.({ room: serializeRoom(room), question: currentQuestion });
  });

  socket.on('room:join', ({ roomCode, playerName, userId }, cb) => {
    const code = String(roomCode || '').trim().toUpperCase();
    const room = liveRooms.get(code);
    if (!room) {
      return cb?.({ error: 'Room not found. Check the room code.' });
    }
    if (room.status === 'finished') {
      return cb?.({ error: 'This live quiz has already ended.' });
    }

    const player = {
      socketId: socket.id,
      userId: userId || null,
      name: String(playerName || 'Player').trim(),
      score: 0,
      correctCount: 0,
      streak: 0,
      answeredCurrent: false,
      answers: [],
    };

    room.players.set(socket.id, player);
    socket.join(code);
    const serialized = serializeRoom(room);
    io.to(code).emit('room:state', serialized);
    io.emit('rooms:list', getPublicRoomsList());
    cb?.({ room: serialized });
  });

  socket.on('room:start', ({ roomCode }, cb) => {
    const room = liveRooms.get(roomCode);
    if (!room) return cb?.({ error: 'Room not found.' });
    if (room.hostSocketId !== socket.id) return cb?.({ error: 'Only the host can start.' });
    if (room.players.size === 0) return cb?.({ error: 'Wait for at least 1 player to join.' });

    sendNextQuestion(room);
    io.emit('rooms:list', getPublicRoomsList());
    cb?.({ ok: true });
  });

  socket.on('room:answer', ({ roomCode, questionIndex, optionIndex }, cb) => {
    const room = liveRooms.get(roomCode);
    if (!room || room.status !== 'question') return cb?.({ error: 'Question not active.' });
    if (questionIndex !== room.questionIndex) return cb?.({ error: 'Question mismatch.' });

    const player = room.players.get(socket.id);
    if (!player || player.answeredCurrent) return;

    player.answeredCurrent = true;
    player.answers[questionIndex] = optionIndex;

    const q = room.quiz.questions[questionIndex];
    const isCorrect = optionIndex === q.correctIndex;
    let pointsEarned = 0;

    if (isCorrect) {
      const elapsedSec = (Date.now() - room.questionStartTime) / 1000;
      const remainingRatio = Math.max(0, (room.questionDuration - elapsedSec) / room.questionDuration);
      const speedBonus = Math.round(remainingRatio * 50);
      pointsEarned = 100 + speedBonus;
      player.score += pointsEarned;
      player.correctCount += 1;
      player.streak += 1;
    } else {
      player.streak = 0;
    }

    cb?.({ received: true, isCorrect, pointsEarned });
    io.to(roomCode).emit('room:state', serializeRoom(room));

    const allAnswered = Array.from(room.players.values()).every((p) => p.answeredCurrent);
    if (allAnswered && room.players.size > 0) {
      revealQuestionAnswer(room);
    }
  });

  socket.on('room:next', ({ roomCode }) => {
    const room = liveRooms.get(roomCode);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.status === 'question') {
      revealQuestionAnswer(room);
    } else if (room.status === 'reveal') {
      sendNextQuestion(room);
    }
  });

  socket.on('room:leave', ({ roomCode }) => {
    const room = liveRooms.get(roomCode);
    if (!room) return;
    socket.leave(roomCode);
    if (room.players.has(socket.id)) {
      room.players.delete(socket.id);
      io.to(roomCode).emit('room:state', serializeRoom(room));
      io.emit('rooms:list', getPublicRoomsList());
    }
  });

  socket.on('room:kick', ({ roomCode, targetSocketId }) => {
    const room = liveRooms.get(roomCode);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.players.has(targetSocketId)) {
      room.players.delete(targetSocketId);
      io.to(targetSocketId).emit('room:closed', { message: 'You were removed from the room by the host.' });
      const targetSock = io.sockets.sockets.get(targetSocketId);
      if (targetSock) targetSock.leave(roomCode);
      io.to(roomCode).emit('room:state', serializeRoom(room));
      io.emit('rooms:list', getPublicRoomsList());
    }
  });

  socket.on('room:close', ({ roomCode }) => {
    const room = liveRooms.get(roomCode);
    if (!room || room.hostSocketId !== socket.id) return;
    clearRoomTimers(room);
    io.to(roomCode).emit('room:closed', { message: 'Host ended the live quiz room.' });
    liveRooms.delete(roomCode);
    broadcastGlobalUpdates();
  });

  socket.on('disconnect', () => {
    for (const [code, room] of liveRooms.entries()) {
      if (room.players.has(socket.id)) {
        room.players.delete(socket.id);
        io.to(code).emit('room:state', serializeRoom(room));
        io.emit('rooms:list', getPublicRoomsList());
      }
      // Only close waiting room if host leaves; active rooms allow host reconnect via room:rejoin
      if (room.hostSocketId === socket.id && room.status === 'waiting') {
        clearRoomTimers(room);
        io.to(code).emit('room:closed', { message: 'Host disconnected from the lobby.' });
        liveRooms.delete(code);
        io.emit('rooms:list', getPublicRoomsList());
        io.emit('stats:update', store.getStats(liveRooms.size));
      }
    }
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => {
  console.log(`Quizzo server running at http://localhost:${PORT}`);
});
