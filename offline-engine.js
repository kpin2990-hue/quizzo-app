// Standalone Browser Engine for direct file:// opening (no localhost required)
// Uses localStorage for persistence and BroadcastChannel for real-time cross-tab sync.
(function (global) {
  const STORAGE_KEY = 'quizzo_standalone_db_v2';
  const CHANNEL_NAME = 'quizzo_realtime_channel';

  function isStrongPassword(pw) {
    const s = String(pw || '');
    return s.length >= 8 && /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s) && /[^A-Za-z0-9]/.test(s);
  }

  const defaultUsers = [
    { id: 'u-rahul', name: 'Rahul Verma', email: 'rahul@quizzo.com', phone: '9876543210', course: 'B.Tech CSE', role: 'student', password: 'Rahul@123' },
    { id: 'u-aman', name: 'Aman Sharma', email: 'aman@quizzo.com', phone: '9876543211', course: 'BCA', role: 'student', password: 'Aman@123' },
    { id: 'u-priya', name: 'Priya Singh', email: 'priya@quizzo.com', phone: '9876543212', course: 'MCA', role: 'student', password: 'Priya@123' },
    { id: 'u-admin', name: 'Quizzo Host', email: 'admin@quizzo.com', phone: '9999999999', course: 'Faculty / Host', role: 'admin', password: 'Admin@123' },
  ];

  const defaultQuizzes = [
    {
      id: 'q-html',
      title: 'HTML5 Mastery',
      category: 'HTML',
      difficulty: 'Beginner',
      durationSeconds: 300,
      description: 'Test your knowledge of semantic HTML5 tags, forms, accessibility, and modern web structure.',
      questions: [
        { id: 'html-1', text: 'Which HTML5 element is used to define navigation links?', options: ['<navigate>', '<nav>', '<links>', '<menu-bar>'], correctIndex: 1, explanation: 'The <nav> element represents a section of a page whose purpose is to provide navigation links.' },
        { id: 'html-2', text: 'What is the correct HTML element for playing video files?', options: ['<media>', '<movie>', '<video>', '<play>'], correctIndex: 2, explanation: 'HTML5 introduced the <video> element for embedding video content directly in web pages.' },
        { id: 'html-3', text: 'Which attribute specifies that an input field must be filled out before submitting?', options: ['validate', 'required', 'mandatory', 'placeholder'], correctIndex: 1, explanation: 'The boolean "required" attribute enforces that the user must fill in a value before form submission.' },
        { id: 'html-4', text: 'Which HTML tag is used to define an internal style sheet?', options: ['<css>', '<script>', '<style>', '<link>'], correctIndex: 2, explanation: 'The <style> tag is used to embed CSS rules directly inside an HTML document.' },
        { id: 'html-5', text: 'What does the "alt" attribute on an <img> tag provide?', options: ['Image alignment', 'Alternative text for screen readers and broken images', 'Animation timing', 'Image resolution'], correctIndex: 1, explanation: 'The alt attribute improves accessibility for screen readers and displays fallback text if the image fails to load.' },
        { id: 'html-6', text: 'Which semantic tag represents independent, self-contained content like a blog post?', options: ['<section>', '<div>', '<article>', '<aside>'], correctIndex: 2, explanation: '<article> represents a self-contained composition that could be distributed independently.' },
        { id: 'html-7', text: 'Which input type is used for selecting a date in HTML5?', options: ['type="calendar"', 'type="date"', 'type="day"', 'type="datetime-text"'], correctIndex: 1, explanation: '<input type="date"> renders a native date picker.' },
        { id: 'html-8', text: 'What is the purpose of the <!DOCTYPE html> declaration?', options: ['Imports CSS', 'Tells the browser the document is HTML5', 'Creates a comment', 'Links JavaScript'], correctIndex: 1, explanation: '<!DOCTYPE html> enables HTML5 standards mode.' },
        { id: 'html-9', text: 'Which HTML element groups related options in a drop-down list?', options: ['<group>', '<optgroup>', '<optionlist>', '<fieldset>'], correctIndex: 1, explanation: '<optgroup> groups related <option> elements.' },
        { id: 'html-10', text: 'Which attribute opens a hyperlink in a new browser tab?', options: ['open="_new"', 'target="_blank"', 'href="newtab"', 'rel="tab"'], correctIndex: 1, explanation: 'target="_blank" opens the link in a new tab.' },
      ],
    },
    {
      id: 'q-css',
      title: 'CSS3, Flexbox & Grid',
      category: 'CSS',
      difficulty: 'Intermediate',
      durationSeconds: 300,
      description: 'Master modern layouts, selectors, specificity, Flexbox, Grid, and responsive design.',
      questions: [
        { id: 'css-1', text: 'Which CSS property is used to change the text color of an element?', options: ['font-color', 'text-color', 'color', 'fgcolor'], correctIndex: 2, explanation: 'The "color" property sets the foreground color of an element’s text content.' },
        { id: 'css-2', text: 'In Flexbox, which property aligns items along the main axis?', options: ['align-items', 'justify-content', 'flex-wrap', 'place-items'], correctIndex: 1, explanation: 'justify-content distributes space and aligns flex items along the main axis.' },
        { id: 'css-3', text: 'Which CSS unit is relative to the font-size of the root (<html>) element?', options: ['em', 'px', 'rem', 'vh'], correctIndex: 2, explanation: 'rem stands for "root em" and is always relative to the root html element font-size.' },
        { id: 'css-4', text: 'How do you create a 3-column equal-width Grid layout?', options: ['grid-template-columns: 3fr;', 'grid-template-columns: repeat(3, 1fr);', 'grid-columns: 3;', 'display: flex-grid(3);'], correctIndex: 1, explanation: 'repeat(3, 1fr) creates three columns that each take an equal fraction of available space.' },
        { id: 'css-5', text: 'Which selector has the highest specificity?', options: ['.card', 'div', '#header', '*'], correctIndex: 2, explanation: 'ID selectors (#header) have higher specificity than class or element selectors.' },
        { id: 'css-6', text: 'What does "box-sizing: border-box" do?', options: ['Adds a 3D border around the box', 'Includes padding and border in the element’s total width and height', 'Hides overflow outside the border', 'Removes default margin'], correctIndex: 1, explanation: 'border-box makes width and height include content, padding, and border.' },
        { id: 'css-7', text: 'Which property controls the stacking order of positioned elements?', options: ['order', 'layer', 'z-index', 'stack'], correctIndex: 2, explanation: 'z-index specifies the stack order.' },
        { id: 'css-8', text: 'Which pseudo-class applies styles when a user hovers over an element?', options: [':focus', ':active', ':hover', ':visited'], correctIndex: 2, explanation: ':hover matches on mouse hover.' },
        { id: 'css-9', text: 'What is used in CSS to create responsive designs for different screen sizes?', options: ['@keyframes', '@media queries', '@import', '@supports'], correctIndex: 1, explanation: '@media queries apply styles conditionally.' },
        { id: 'css-10', text: 'Which CSS property adds space inside an element’s border?', options: ['margin', 'padding', 'gap', 'spacing'], correctIndex: 1, explanation: 'padding adds inner spacing.' },
      ],
    },
    {
      id: 'q-js',
      title: 'JavaScript ES6+ Sprint',
      category: 'JavaScript',
      difficulty: 'Intermediate',
      durationSeconds: 360,
      description: 'Deep dive into closures, promises, async/await, array methods, and DOM manipulation.',
      questions: [
        { id: 'js-1', text: 'Which keyword declares a block-scoped variable whose reference cannot be reassigned?', options: ['var', 'let', 'const', 'static'], correctIndex: 2, explanation: 'const creates a block-scoped binding that cannot be reassigned.' },
        { id: 'js-2', text: 'What is the output of: typeof null ?', options: ['"null"', '"undefined"', '"object"', '"boolean"'], correctIndex: 2, explanation: 'In JavaScript, typeof null returns "object" due to a historic quirk.' },
        { id: 'js-3', text: 'Which Array method creates a new array with all elements that pass a test?', options: ['map()', 'forEach()', 'filter()', 'reduce()'], correctIndex: 2, explanation: 'filter() returns a new array containing only elements that pass the test.' },
        { id: 'js-4', text: 'What does "async" before a function declaration ensure?', options: ['Runs on a separate CPU thread', 'Always returns a Promise', 'Executes synchronously', 'Cannot throw errors'], correctIndex: 1, explanation: 'An async function always wraps its return value in a Promise.' },
        { id: 'js-5', text: 'Which operator checks both value and type equality without type coercion?', options: ['==', '=', '===', '!=='], correctIndex: 2, explanation: 'Strict equality (===) compares both value and type.' },
        { id: 'js-6', text: 'How do you convert a JavaScript object into a JSON string?', options: ['JSON.parse()', 'JSON.stringify()', 'Object.toJSON()', 'JSON.encode()'], correctIndex: 1, explanation: 'JSON.stringify(obj) serializes a JS value to JSON.' },
        { id: 'js-7', text: 'Which method attaches an event handler to a DOM element?', options: ['attachEvent()', 'addEventListener()', 'onEvent()', 'bindEvent()'], correctIndex: 1, explanation: 'addEventListener() registers an event listener.' },
        { id: 'js-8', text: 'What does the spread operator (...) do on an array?', options: ['Deletes elements', 'Expands iterable elements into individual items', 'Sorts the array', 'Converts to string'], correctIndex: 1, explanation: 'Spread syntax expands iterable items.' },
        { id: 'js-9', text: 'Which Promise method waits for all promises in an array to resolve?', options: ['Promise.any()', 'Promise.race()', 'Promise.all()', 'Promise.resolve()'], correctIndex: 2, explanation: 'Promise.all() resolves when all promises resolve.' },
        { id: 'js-10', text: 'What is a closure in JavaScript?', options: ['A loop that never ends', 'A function bundled with its lexical scope', 'A way to close browser tabs', 'A syntax error'], correctIndex: 1, explanation: 'A closure retains access to its outer lexical scope.' },
      ],
    },
    {
      id: 'q-python',
      title: 'Python Fundamentals',
      category: 'Python',
      difficulty: 'Beginner',
      durationSeconds: 300,
      description: 'Core Python syntax, data structures, list comprehensions, and functions.',
      questions: [
        { id: 'py-1', text: 'Which data type in Python is immutable?', options: ['list', 'dict', 'set', 'tuple'], correctIndex: 3, explanation: 'Tuples are immutable sequences in Python.' },
        { id: 'py-2', text: 'What keyword is used to define a function in Python?', options: ['function', 'func', 'def', 'define'], correctIndex: 2, explanation: 'Python functions are defined using "def".' },
        { id: 'py-3', text: 'What is the output of len("Quizzo")?', options: ['5', '6', '7', 'Error'], correctIndex: 1, explanation: '"Quizzo" has 6 characters.' },
        { id: 'py-4', text: 'Which operator is used for floor (integer) division in Python?', options: ['/', '//', '%', '**'], correctIndex: 1, explanation: '// performs floor division.' },
        { id: 'py-5', text: 'How do you start a single-line comment in Python?', options: ['//', '/*', '#', '--'], correctIndex: 2, explanation: 'Python uses # for single-line comments.' },
        { id: 'py-6', text: 'Which keyword is used to handle exceptions in Python?', options: ['catch', 'except', 'error', 'handle'], correctIndex: 1, explanation: 'Python uses try...except blocks.' },
        { id: 'py-7', text: 'What is the output of 2 ** 3 in Python?', options: ['5', '6', '8', '9'], correctIndex: 2, explanation: '2 ** 3 equals 8.' },
        { id: 'py-8', text: 'Which method adds a single item to the end of a Python list?', options: ['add()', 'push()', 'append()', 'insert()'], correctIndex: 2, explanation: 'append() adds an item to the end.' },
        { id: 'py-9', text: 'What does [x*2 for x in range(3)] evaluate to?', options: ['[2, 4, 6]', '[0, 2, 4]', '[0, 1, 2]', '[1, 2, 3]'], correctIndex: 1, explanation: 'Produces [0, 2, 4].' },
        { id: 'py-10', text: 'Which collection in Python stores unique elements with no duplicates?', options: ['list', 'tuple', 'set', 'string'], correctIndex: 2, explanation: 'A set stores unique elements.' },
      ],
    },
    {
      id: 'q-gk',
      title: 'Tech & Computer Science GK',
      category: 'General Tech',
      difficulty: 'Mixed',
      durationSeconds: 300,
      description: 'Networking, databases, OS concepts, and general technology trivia.',
      questions: [
        { id: 'gk-1', text: 'What does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Transmission Text Program', 'Hyperlink Tracking Terminal Process', 'Host Transfer Transport Protocol'], correctIndex: 0, explanation: 'HTTP stands for HyperText Transfer Protocol.' },
        { id: 'gk-2', text: 'Which protocol is used for real-time bidirectional communication over TCP?', options: ['FTP', 'SMTP', 'WebSocket', 'POP3'], correctIndex: 2, explanation: 'WebSocket enables full-duplex real-time communication.' },
        { id: 'gk-3', text: 'In SQL, which command retrieves data from a database?', options: ['GET', 'FETCH', 'SELECT', 'PULL'], correctIndex: 2, explanation: 'SELECT queries and retrieves rows from tables.' },
        { id: 'gk-4', text: 'Which data structure follows LIFO (Last In, First Out)?', options: ['Queue', 'Stack', 'Linked List', 'Hash Table'], correctIndex: 1, explanation: 'A Stack follows Last-In, First-Out order.' },
        { id: 'gk-5', text: 'What is the default port for HTTPS?', options: ['80', '21', '443', '8080'], correctIndex: 2, explanation: 'HTTPS uses port 443 by default.' },
        { id: 'gk-6', text: 'What does CPU stand for?', options: ['Central Processing Unit', 'Computer Personal Unit', 'Core Program Utility', 'Central Program Unit'], correctIndex: 0, explanation: 'Central Processing Unit.' },
        { id: 'gk-7', text: 'Which Git command stages changes for the next commit?', options: ['git push', 'git commit', 'git add', 'git status'], correctIndex: 2, explanation: 'git add stages changes.' },
        { id: 'gk-8', text: 'Which data structure uses FIFO (First In, First Out)?', options: ['Stack', 'Queue', 'Tree', 'Graph'], correctIndex: 1, explanation: 'Queue uses FIFO.' },
        { id: 'gk-9', text: 'What does DNS translate domain names into?', options: ['MAC addresses', 'IP addresses', 'HTML files', 'Port numbers'], correctIndex: 1, explanation: 'DNS translates domain names to IP addresses.' },
        { id: 'gk-10', text: 'Which HTTP status code means "Not Found"?', options: ['200', '301', '403', '404'], correctIndex: 3, explanation: '404 means Not Found.' },
      ],
    },
  ];

  const defaultAttempts = [
    { id: 'att-1', userId: 'u-rahul', userName: 'Rahul Verma', quizId: 'q-html', quizTitle: 'HTML5 Mastery', category: 'HTML', mode: 'solo', score: 95, correctCount: 6, totalQuestions: 6, percentage: 100, timeTakenSeconds: 64, createdAt: '2026-06-20T10:15:00.000Z' },
    { id: 'att-2', userId: 'u-rahul', userName: 'Rahul Verma', quizId: 'q-css', quizTitle: 'CSS3, Flexbox & Grid', category: 'CSS', mode: 'solo', score: 85, correctCount: 5, totalQuestions: 6, percentage: 83, timeTakenSeconds: 92, createdAt: '2026-06-22T14:30:00.000Z' },
    { id: 'att-3', userId: 'u-aman', userName: 'Aman Sharma', quizId: 'q-js', quizTitle: 'JavaScript ES6+ Sprint', category: 'JavaScript', mode: 'live', score: 90, correctCount: 5, totalQuestions: 6, percentage: 83, timeTakenSeconds: 105, createdAt: '2026-06-23T16:00:00.000Z' },
    { id: 'att-4', userId: 'u-priya', userName: 'Priya Singh', quizId: 'q-python', quizTitle: 'Python Fundamentals', category: 'Python', mode: 'solo', score: 88, correctCount: 4, totalQuestions: 5, percentage: 80, timeTakenSeconds: 70, createdAt: '2026-06-24T11:20:00.000Z' },
  ];

  const defaultNotifications = [
    { id: 'n-1', title: 'Direct Offline/Browser Mode Active', message: 'Running directly in your browser with localStorage & cross-tab real-time sync!', type: 'info', createdAt: new Date().toISOString() },
    { id: 'n-2', title: 'New Quiz Added', message: 'JavaScript ES6+ Sprint is ready to play.', type: 'quiz', createdAt: '2026-06-24T09:30:00.000Z' },
    { id: 'n-3', title: 'Leaderboard Updated', message: 'Rahul Verma is currently leading with 95 pts.', type: 'trophy', createdAt: '2026-06-22T15:00:00.000Z' },
  ];

  function loadDB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.quizzes && parsed.users) return parsed;
      }
    } catch {}
    const init = {
      users: defaultUsers,
      quizzes: defaultQuizzes,
      attempts: defaultAttempts,
      notifications: defaultNotifications,
      rooms: {},
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
    return init;
  }

  function saveDB(db) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }

  function computeStats(db) {
    const roomsCount = Object.values(db.rooms || {}).filter((r) => r.status !== 'finished').length;
    return {
      totalQuizzes: db.quizzes.length,
      totalParticipants: db.users.length,
      totalQuestions: db.quizzes.reduce((s, q) => s + q.questions.length, 0),
      topScore: db.attempts.reduce((m, a) => Math.max(m, a.score), 0),
      totalAttempts: db.attempts.length,
      activeRoomsCount: roomsCount,
    };
  }

  function computeLeaderboard(db, quizId = null) {
    const filtered = quizId ? db.attempts.filter((a) => a.quizId === quizId) : db.attempts;
    const map = new Map();
    for (const att of filtered) {
      const key = att.userId || `guest:${att.userName}`;
      const existing = map.get(key) || {
        key, userId: att.userId, name: att.userName,
        bestScore: 0, totalScore: 0, attemptsCount: 0, totalPercentage: 0,
        lastQuizTitle: att.quizTitle, lastPlayedAt: att.createdAt,
      };
      existing.bestScore = Math.max(existing.bestScore, att.score);
      existing.totalScore += att.score;
      existing.attemptsCount += 1;
      existing.totalPercentage += att.percentage;
      if (new Date(att.createdAt) >= new Date(existing.lastPlayedAt)) {
        existing.lastQuizTitle = att.quizTitle;
        existing.lastPlayedAt = att.createdAt;
      }
      map.set(key, existing);
    }
    const list = Array.from(map.values()).map((e) => {
      const u = e.userId ? db.users.find((x) => x.id === e.userId) : null;
      return { ...e, course: u ? u.course : 'Guest', avgPercentage: Math.round(e.totalPercentage / e.attemptsCount) };
    });
    list.sort((a, b) => b.bestScore - a.bestScore || b.avgPercentage - a.avgPercentage);
    return list.map((item, i) => ({ rank: i + 1, ...item }));
  }

  function getPublicRooms(db) {
    return Object.values(db.rooms || {})
      .filter((r) => r.status !== 'finished')
      .map((r) => ({
        roomCode: r.roomCode,
        quizId: r.quizId,
        quizTitle: r.quizTitle,
        category: r.category,
        hostName: r.hostName,
        status: r.status,
        playerCount: r.players.length,
        totalQuestions: r.totalQuestions,
      }));
  }

  function createOfflineSocket() {
    const listeners = new Map();
    const clientId = 'tab-' + Math.random().toString(36).slice(2, 9);
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
    let roomTimer = null;
    let revealTimer = null;

    function trigger(event, payload) {
      (listeners.get(event) || []).forEach((fn) => fn(payload));
    }

    function broadcastAll(event, payload) {
      trigger(event, payload);
      if (channel) channel.postMessage({ event, payload });
    }

    if (channel) {
      channel.onmessage = (e) => {
        const { event, payload } = e.data || {};
        if (event) trigger(event, payload);
      };
    }

    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        const db = loadDB();
        trigger('stats:update', computeStats(db));
        trigger('leaderboard:update', computeLeaderboard(db));
        trigger('notifications:update', db.notifications);
        trigger('rooms:list', getPublicRooms(db));
      }
    });

    function runQuestion(roomCode) {
      clearTimeout(roomTimer);
      clearTimeout(revealTimer);
      const db = loadDB();
      const room = db.rooms[roomCode];
      if (!room) return;
      const quiz = db.quizzes.find((q) => q.id === room.quizId);
      room.questionIndex += 1;
      if (room.questionIndex >= quiz.questions.length) {
        room.status = 'finished';
        const results = room.players.map((p) => {
          const pct = Math.round((p.correctCount / quiz.questions.length) * 100);
          const att = {
            id: 'att-' + Date.now() + Math.random().toString(36).slice(2, 5),
            userId: p.userId || null,
            userName: p.name,
            quizId: quiz.id,
            quizTitle: quiz.title,
            category: quiz.category,
            mode: 'live',
            score: p.score,
            correctCount: p.correctCount,
            totalQuestions: quiz.questions.length,
            percentage: pct,
            timeTakenSeconds: quiz.questions.length * room.questionDuration,
            createdAt: new Date().toISOString(),
          };
          db.attempts.unshift(att);
          return att;
        }).sort((a, b) => b.score - a.score);
        db.notifications.unshift({ id: 'n-' + Date.now(), title: 'Live Quiz Completed', message: `${quiz.title} live room finished!`, type: 'trophy', createdAt: new Date().toISOString() });
        saveDB(db);
        broadcastAll('room:finished', { room, results });
        broadcastAll('stats:update', computeStats(db));
        broadcastAll('leaderboard:update', computeLeaderboard(db));
        broadcastAll('notifications:update', db.notifications);
        broadcastAll('rooms:list', getPublicRooms(db));
        return;
      }

      room.status = 'question';
      room.questionStartTime = Date.now();
      room.players.forEach((p) => { p.answeredCurrent = false; });
      saveDB(db);
      const q = quiz.questions[room.questionIndex];
      broadcastAll('room:question', {
        room,
        question: { index: room.questionIndex, total: quiz.questions.length, text: q.text, options: q.options, duration: room.questionDuration },
      });
      roomTimer = setTimeout(() => revealAnswer(roomCode), room.questionDuration * 1000);
    }

    function revealAnswer(roomCode) {
      clearTimeout(roomTimer);
      clearTimeout(revealTimer);
      const db = loadDB();
      const room = db.rooms[roomCode];
      if (!room || room.status !== 'question') return;
      const quiz = db.quizzes.find((q) => q.id === room.quizId);
      const q = quiz.questions[room.questionIndex];
      room.status = 'reveal';
      saveDB(db);
      broadcastAll('room:reveal', { room, questionIndex: room.questionIndex, correctIndex: q.correctIndex, explanation: q.explanation });
      revealTimer = setTimeout(() => runQuestion(roomCode), 3500);
    }

    return {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
      },
      emit(event, data, cb) {
        const db = loadDB();
        if (event === 'room:create') {
          const quiz = db.quizzes.find((q) => q.id === data.quizId);
          if (!quiz) return cb?.({ error: 'Quiz not found' });
          const code = Math.random().toString(36).substring(2, 8).toUpperCase();
          const room = {
            roomCode: code, quizId: quiz.id, quizTitle: quiz.title, category: quiz.category,
            hostSocketId: clientId, hostName: data.hostName || 'Host', status: 'waiting',
            questionIndex: -1, totalQuestions: quiz.questions.length,
            questionDuration: data.questionDuration || 20, players: [],
          };
          db.rooms[code] = room;
          saveDB(db);
          broadcastAll('rooms:list', getPublicRooms(db));
          broadcastAll('stats:update', computeStats(db));
          cb?.({ room });
        } else if (event === 'room:join') {
          const code = String(data.roomCode || '').trim().toUpperCase();
          const room = db.rooms[code];
          if (!room) return cb?.({ error: 'Room not found. Check the code.' });
          if (room.status === 'finished') return cb?.({ error: 'Room already finished.' });
          if (!room.players.some((p) => p.socketId === clientId)) {
            room.players.push({ socketId: clientId, userId: data.userId || null, name: data.playerName || 'Player', score: 0, correctCount: 0, answeredCurrent: false });
          }
          saveDB(db);
          broadcastAll('room:state', room);
          broadcastAll('rooms:list', getPublicRooms(db));
          cb?.({ room });
        } else if (event === 'room:start') {
          runQuestion(data.roomCode);
          cb?.({ ok: true });
        } else if (event === 'room:answer') {
          const room = db.rooms[data.roomCode];
          if (!room || room.status !== 'question') return;
          const player = room.players.find((p) => p.socketId === clientId);
          const quiz = db.quizzes.find((q) => q.id === room.quizId);
          const q = quiz.questions[data.questionIndex];
          if (!player || player.answeredCurrent) return;
          player.answeredCurrent = true;
          const isCorrect = data.optionIndex === q.correctIndex;
          let pts = 0;
          if (isCorrect) {
            const elapsed = (Date.now() - room.questionStartTime) / 1000;
            const bonus = Math.round(Math.max(0, (room.questionDuration - elapsed) / room.questionDuration) * 50);
            pts = 100 + bonus;
            player.score += pts;
            player.correctCount += 1;
          }
          room.players.sort((a, b) => b.score - a.score);
          saveDB(db);
          cb?.({ received: true, isCorrect, pointsEarned: pts });
          broadcastAll('room:state', room);
          if (room.players.every((p) => p.answeredCurrent)) revealAnswer(data.roomCode);
        } else if (event === 'room:next') {
          const room = db.rooms[data.roomCode];
          if (!room) return;
          if (room.status === 'question') revealAnswer(data.roomCode);
          else if (room.status === 'reveal') runQuestion(data.roomCode);
        } else if (event === 'room:leave') {
          const room = db.rooms[data.roomCode];
          if (room) {
            room.players = room.players.filter((p) => p.socketId !== clientId);
            saveDB(db);
            broadcastAll('room:state', room);
            broadcastAll('rooms:list', getPublicRooms(db));
          }
        }
      },
    };
  }

  async function offlineApi(url, options = {}) {
    const db = loadDB();
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const authHeader = options.headers?.Authorization || '';
    const tokenUserId = authHeader.startsWith('Bearer offline:') ? authHeader.slice(15) : null;
    const currentUser = tokenUserId ? db.users.find((u) => u.id === tokenUserId) : null;

    if (url === '/api/bootstrap') {
      if (!currentUser) {
        return { stats: { activeRoomsCount: 0 }, leaderboard: [], quizzes: [], notifications: [], activeRooms: [] };
      }
      return {
        stats: currentUser.role === 'admin' ? computeStats(db) : { activeRoomsCount: getPublicRooms(db).length, totalQuizzes: db.quizzes.length },
        leaderboard: currentUser.role === 'admin' ? computeLeaderboard(db) : [],
        quizzes: db.quizzes.map((q) => ({ id: q.id, title: q.title, category: q.category, difficulty: q.difficulty, durationSeconds: q.durationSeconds, description: q.description, questionCount: q.questions.length })),
        notifications: db.notifications,
        activeRooms: getPublicRooms(db),
      };
    }

    if (url === '/api/auth/login' && method === 'POST') {
      const u = db.users.find((x) => x.email.toLowerCase() === String(body.email || '').toLowerCase() && x.password === body.password);
      if (!u) throw new Error('Invalid email or password.');
      const { password, ...safe } = u;
      return { token: `offline:${u.id}`, user: safe };
    }

    if (url === '/api/auth/register' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!isStrongPassword(body.password)) throw new Error('Password must be 8+ chars with Capital, Small, Number & Symbol.');
      if (db.users.some((x) => x.email.toLowerCase() === email)) throw new Error('Email already registered.');
      const u = { id: 'u-' + Date.now(), name: body.name, email, phone: body.phone || '', course: body.course || 'Student', role: 'student', password: body.password };
      db.users.push(u);
      db.notifications.unshift({ id: 'n-' + Date.now(), title: 'New Participant Joined', message: `${u.name} registered for Quizzo.`, type: 'info', createdAt: new Date().toISOString() });
      saveDB(db);
      const { password, ...safe } = u;
      return { token: `offline:${u.id}`, user: safe };
    }

    if (url === '/api/auth/request-otp' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const u = db.users.find((x) => x.email.toLowerCase() === email);
      if (!u) throw new Error('No account found with this email.');
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      sessionStorage.setItem('quizzo_offline_otp_' + email, JSON.stringify({ otp, exp: Date.now() + 300000 }));
      return { ok: true, message: '6-digit OTP sent in real time (valid 5 min).', demoOtp: otp };
    }

    if (url === '/api/auth/reset-password-otp' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const rawOtp = sessionStorage.getItem('quizzo_offline_otp_' + email);
      if (!rawOtp) throw new Error('Please request an OTP first.');
      const rec = JSON.parse(rawOtp);
      if (Date.now() > rec.exp) throw new Error('OTP expired.');
      if (rec.otp !== String(body.otp || '').trim()) throw new Error('Invalid OTP.');
      if (!isStrongPassword(body.newPassword)) throw new Error('New password must be 8+ chars with Capital, Small, Number & Symbol.');
      const u = db.users.find((x) => x.email.toLowerCase() === email);
      if (!u) throw new Error('Account not found.');
      u.password = body.newPassword;
      sessionStorage.removeItem('quizzo_offline_otp_' + email);
      saveDB(db);
      return { ok: true, message: 'OTP verified! Password updated successfully.' };
    }

    if (url === '/api/auth/reset-password' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const phone = String(body.phone || '').trim();
      if (!isStrongPassword(body.newPassword)) throw new Error('New password must be 8+ chars with Capital, Small, Number & Symbol.');
      const u = db.users.find((x) => x.email.toLowerCase() === email && x.phone === phone);
      if (!u) throw new Error('Email or registered mobile number did not match.');
      u.password = body.newPassword;
      saveDB(db);
      return { ok: true, message: 'Password updated successfully.' };
    }

    if (url === '/api/auth/me') {
      if (!currentUser) throw new Error('Not authenticated');
      const { password, ...safe } = currentUser;
      return { user: safe };
    }

    if (url === '/api/auth/logout') return { ok: true };

    if (url === '/api/auth/profile' && method === 'PUT') {
      if (!currentUser) throw new Error('Not authenticated');
      if (body.name) currentUser.name = body.name;
      if (body.phone !== undefined) currentUser.phone = body.phone;
      if (body.course !== undefined) currentUser.course = body.course;
      saveDB(db);
      const { password, ...safe } = currentUser;
      return { user: safe };
    }

    if (url === '/api/quizzes' && method === 'GET') {
      if (!currentUser) throw new Error('Login required.');
      return { quizzes: db.quizzes.map((q) => ({ id: q.id, title: q.title, category: q.category, difficulty: q.difficulty, durationSeconds: q.durationSeconds, description: q.description, questionCount: q.questions.length })) };
    }

    if (url === '/api/quizzes' && method === 'POST') {
      if (!currentUser || currentUser.role !== 'admin') throw new Error('Admin/Host permission required.');
      const quiz = { id: 'q-' + Date.now(), ...body, questions: body.questions.map((q, i) => ({ ...q, id: `q-${Date.now()}-${i}` })) };
      db.quizzes.unshift(quiz);
      db.notifications.unshift({ id: 'n-' + Date.now(), title: 'New Quiz Published', message: `${quiz.title} is now available.`, type: 'quiz', createdAt: new Date().toISOString() });
      saveDB(db);
      return { quiz };
    }

    if (url.startsWith('/api/quizzes/') && !url.endsWith('/submit') && method === 'PUT') {
      if (!currentUser || currentUser.role !== 'admin') throw new Error('Admin/Host permission required.');
      const quizId = url.split('/')[3].split('?')[0];
      const idx = db.quizzes.findIndex((q) => q.id === quizId);
      if (idx === -1) throw new Error('Quiz not found');
      db.quizzes[idx] = { ...db.quizzes[idx], ...body, id: quizId };
      saveDB(db);
      return { quiz: db.quizzes[idx] };
    }

    if (url.startsWith('/api/quizzes/') && !url.endsWith('/submit') && method === 'DELETE') {
      if (!currentUser || currentUser.role !== 'admin') throw new Error('Admin/Host permission required.');
      const quizId = url.split('/')[3].split('?')[0];
      db.quizzes = db.quizzes.filter((q) => q.id !== quizId);
      saveDB(db);
      return { ok: true };
    }

    if (url.startsWith('/api/quizzes/') && url.endsWith('/submit') && method === 'POST') {
      if (!currentUser) throw new Error('Login required to submit quiz.');
      const quizId = url.split('/')[3];
      const quiz = db.quizzes.find((q) => q.id === quizId);
      if (!quiz) throw new Error('Quiz not found');
      let correctCount = 0;
      const breakdown = quiz.questions.map((q, i) => {
        let selectedIndex = -1;
        if (body.answerMap && typeof body.answerMap[q.id] === 'number') {
          selectedIndex = body.answerMap[q.id];
        } else if (typeof body.answers?.[i] === 'number') {
          selectedIndex = body.answers[i];
        }
        const isCorrect = selectedIndex === q.correctIndex;
        if (isCorrect) correctCount += 1;
        return { questionId: q.id, text: q.text, options: q.options, selectedIndex, correctIndex: q.correctIndex, isCorrect, explanation: q.explanation };
      });
      const totalQuestions = quiz.questions.length;
      const percentage = Math.round((correctCount / Math.max(1, totalQuestions)) * 100);
      const attempt = {
        id: 'att-' + Date.now(),
        userId: currentUser ? currentUser.id : null,
        userName: currentUser ? currentUser.name : (body.playerName || 'Guest Student'),
        quizId: quiz.id, quizTitle: quiz.title, category: quiz.category, mode: 'solo',
        score: percentage, correctCount, totalQuestions, percentage,
        violations: Number(body.violations) || 0,
        timeTakenSeconds: body.timeTakenSeconds || 0, createdAt: new Date().toISOString(),
      };
      db.attempts.unshift(attempt);
      db.notifications.unshift({ id: 'n-' + Date.now(), title: 'Quiz Submitted', message: `${attempt.userName} scored ${attempt.score} pts in ${attempt.quizTitle}.`, type: percentage >= 80 ? 'trophy' : 'info', createdAt: new Date().toISOString() });
      saveDB(db);
      return { attempt, breakdown };
    }

    if (url.startsWith('/api/quizzes/') && method === 'GET') {
      if (!currentUser) throw new Error('Login required.');
      const [pathPart, queryPart] = url.split('?');
      const quizId = pathPart.split('/')[3];
      const quiz = db.quizzes.find((q) => q.id === quizId);
      if (!quiz) throw new Error('Quiz not found');
      const includeAnswers = new URLSearchParams(queryPart || '').get('includeAnswers') === '1' && currentUser?.role === 'admin';
      return {
        quiz: {
          ...quiz,
          questions: quiz.questions.map((q) => (includeAnswers ? q : { id: q.id, text: q.text, options: q.options })),
        },
      };
    }

    if (url === '/api/admin/overview' && method === 'GET') {
      if (!currentUser || currentUser.role !== 'admin') throw new Error('Admin permission required.');
      const students = db.users.map((u) => {
        const atts = db.attempts.filter((a) => a.userId === u.id);
        return {
          id: u.id, name: u.name, email: u.email, phone: u.phone, course: u.course, role: u.role,
          attemptsCount: atts.length, bestScore: atts.reduce((m, a) => Math.max(m, a.score), 0),
        };
      });
      return { students, activeRooms: getPublicRooms(db), stats: computeStats(db), leaderboard: computeLeaderboard(db) };
    }

    if (url.startsWith('/api/admin/rooms/') && url.endsWith('/close') && method === 'POST') {
      if (!currentUser || currentUser.role !== 'admin') throw new Error('Admin permission required.');
      const code = url.split('/')[4];
      delete db.rooms[code];
      saveDB(db);
      return { ok: true };
    }

    if (url.startsWith('/api/attempts')) {
      if (!currentUser) throw new Error('Login required.');
      const qStr = url.split('?')[1] || '';
      const params = new URLSearchParams(qStr);
      const userId = currentUser.role === 'admin' ? params.get('userId') : currentUser.id;
      const attempts = userId ? db.attempts.filter((a) => a.userId === userId) : db.attempts;
      return { attempts };
    }

    if (url.startsWith('/api/leaderboard')) {
      const qStr = url.split('?')[1] || '';
      const params = new URLSearchParams(qStr);
      return { leaderboard: computeLeaderboard(db, params.get('quizId')) };
    }

    throw new Error('Unknown offline endpoint: ' + url);
  }

  global.QuizzoOffline = {
    isStandalone: window.location.protocol === 'file:' || typeof io === 'undefined',
    api: offlineApi,
    createSocket: createOfflineSocket,
    refreshBroadcast(appInstance) {
      const db = loadDB();
      appInstance.stats = computeStats(db);
      appInstance.leaderboard = computeLeaderboard(db);
      appInstance.notifications = db.notifications;
      appInstance.quizzes = db.quizzes.map((q) => ({ id: q.id, title: q.title, category: q.category, difficulty: q.difficulty, durationSeconds: q.durationSeconds, description: q.description, questionCount: q.questions.length }));
      appInstance.renderGlobalStats();
      appInstance.renderHomeLeaderboard();
      appInstance.populateQuizFilters();
    },
  };
})(window);
