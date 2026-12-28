const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password || ''), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function isStrongPassword(password) {
  const pw = String(password || '');
  return (
    pw.length >= 8 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /[0-9]/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw)
  );
}

const seedUsers = [
  {
    id: 'u-rahul',
    name: 'Rahul Verma',
    email: 'rahul@quizzo.com',
    phone: '9876543210',
    course: 'B.Tech CSE',
    role: 'student',
    passwordHash: hashPassword('Rahul@123'),
    createdAt: '2026-06-10T09:00:00.000Z',
  },
  {
    id: 'u-aman',
    name: 'Aman Sharma',
    email: 'aman@quizzo.com',
    phone: '9876543211',
    course: 'BCA',
    role: 'student',
    passwordHash: hashPassword('Aman@123'),
    createdAt: '2026-06-11T09:00:00.000Z',
  },
  {
    id: 'u-priya',
    name: 'Priya Singh',
    email: 'priya@quizzo.com',
    phone: '9876543212',
    course: 'MCA',
    role: 'student',
    passwordHash: hashPassword('Priya@123'),
    createdAt: '2026-06-12T09:00:00.000Z',
  },
  {
    id: 'u-admin',
    name: 'Quizzo Host',
    email: 'admin@quizzo.com',
    phone: '9999999999',
    course: 'Faculty / Host',
    role: 'admin',
    passwordHash: hashPassword('Admin@123'),
    createdAt: '2026-06-01T09:00:00.000Z',
  },
];

const seedQuizzes = [
  {
    id: 'q-html',
    title: 'HTML5 Mastery',
    category: 'HTML',
    difficulty: 'Beginner',
    durationSeconds: 300,
    description: 'Test your knowledge of semantic HTML5 tags, forms, accessibility, and modern web structure.',
    scheduledDate: 'Available Now',
    createdBy: 'u-admin',
    questions: [
      { id: 'html-1', text: 'Which HTML5 element is used to define navigation links?', options: ['<navigate>', '<nav>', '<links>', '<menu-bar>'], correctIndex: 1, explanation: 'The <nav> element represents a section of a page whose purpose is to provide navigation links.' },
      { id: 'html-2', text: 'What is the correct HTML element for playing video files?', options: ['<media>', '<movie>', '<video>', '<play>'], correctIndex: 2, explanation: 'HTML5 introduced the <video> element for embedding video content directly in web pages.' },
      { id: 'html-3', text: 'Which attribute specifies that an input field must be filled out before submitting?', options: ['validate', 'required', 'mandatory', 'placeholder'], correctIndex: 1, explanation: 'The boolean "required" attribute enforces that the user must fill in a value before form submission.' },
      { id: 'html-4', text: 'Which HTML tag is used to define an internal style sheet?', options: ['<css>', '<script>', '<style>', '<link>'], correctIndex: 2, explanation: 'The <style> tag is used to embed CSS rules directly inside an HTML document.' },
      { id: 'html-5', text: 'What does the "alt" attribute on an <img> tag provide?', options: ['Image alignment', 'Alternative text for screen readers and broken images', 'Animation timing', 'Image resolution'], correctIndex: 1, explanation: 'The alt attribute improves accessibility for screen readers and displays fallback text if the image fails to load.' },
      { id: 'html-6', text: 'Which semantic tag represents independent, self-contained content like a blog post?', options: ['<section>', '<div>', '<article>', '<aside>'], correctIndex: 2, explanation: '<article> represents a self-contained composition that could be distributed independently.' },
      { id: 'html-7', text: 'Which input type is used for selecting a date in HTML5?', options: ['type="calendar"', 'type="date"', 'type="day"', 'type="datetime-text"'], correctIndex: 1, explanation: '<input type="date"> renders a native date picker in modern browsers.' },
      { id: 'html-8', text: 'What is the purpose of the <!DOCTYPE html> declaration?', options: ['Imports CSS', 'Tells the browser the document is HTML5', 'Creates a comment', 'Links JavaScript'], correctIndex: 1, explanation: '<!DOCTYPE html> instructs the browser to render the page in HTML5 standards mode.' },
      { id: 'html-9', text: 'Which HTML element is used to group related options in a drop-down list?', options: ['<group>', '<optgroup>', '<optionlist>', '<fieldset>'], correctIndex: 1, explanation: '<optgroup> groups related <option> elements inside a <select> dropdown.' },
      { id: 'html-10', text: 'Which attribute opens a hyperlink in a new browser tab?', options: ['open="_new"', 'target="_blank"', 'href="newtab"', 'rel="tab"'], correctIndex: 1, explanation: 'target="_blank" opens the linked document in a new window or tab.' },
    ],
  },
  {
    id: 'q-css',
    title: 'CSS3, Flexbox & Grid',
    category: 'CSS',
    difficulty: 'Intermediate',
    durationSeconds: 300,
    description: 'Master modern layouts, selectors, specificity, Flexbox, Grid, and responsive design.',
    scheduledDate: 'Available Now',
    createdBy: 'u-admin',
    questions: [
      { id: 'css-1', text: 'Which CSS property is used to change the text color of an element?', options: ['font-color', 'text-color', 'color', 'fgcolor'], correctIndex: 2, explanation: 'The "color" property sets the foreground color of an element’s text content.' },
      { id: 'css-2', text: 'In Flexbox, which property aligns items along the main axis?', options: ['align-items', 'justify-content', 'flex-wrap', 'place-items'], correctIndex: 1, explanation: 'justify-content distributes space and aligns flex items along the main axis.' },
      { id: 'css-3', text: 'Which CSS unit is relative to the font-size of the root (<html>) element?', options: ['em', 'px', 'rem', 'vh'], correctIndex: 2, explanation: 'rem stands for "root em" and is always relative to the root html element font-size.' },
      { id: 'css-4', text: 'How do you create a 3-column equal-width Grid layout?', options: ['grid-template-columns: 3fr;', 'grid-template-columns: repeat(3, 1fr);', 'grid-columns: 3;', 'display: flex-grid(3);'], correctIndex: 1, explanation: 'repeat(3, 1fr) creates three columns that each take an equal fraction of available space.' },
      { id: 'css-5', text: 'Which selector has the highest specificity?', options: ['.card', 'div', '#header', '*'], correctIndex: 2, explanation: 'ID selectors (#header) have higher specificity than class or element selectors.' },
      { id: 'css-6', text: 'What does "box-sizing: border-box" do?', options: ['Adds a 3D border around the box', 'Includes padding and border in the element’s total width and height', 'Hides overflow outside the border', 'Removes default margin'], correctIndex: 1, explanation: 'border-box makes width and height include content, padding, and border.' },
      { id: 'css-7', text: 'Which property controls the stacking order of positioned elements?', options: ['order', 'layer', 'z-index', 'stack'], correctIndex: 2, explanation: 'z-index specifies the stack order of elements with a position other than static.' },
      { id: 'css-8', text: 'Which pseudo-class applies styles when a user hovers over an element?', options: [':focus', ':active', ':hover', ':visited'], correctIndex: 2, explanation: ':hover matches when the user interacts with an element using a pointing device.' },
      { id: 'css-9', text: 'What is used in CSS to create responsive designs for different screen sizes?', options: ['@keyframes', '@media queries', '@import', '@supports'], correctIndex: 1, explanation: '@media rules apply CSS conditionally based on viewport width, height, or device features.' },
      { id: 'css-10', text: 'Which CSS property adds space inside an element’s border?', options: ['margin', 'padding', 'gap', 'spacing'], correctIndex: 1, explanation: 'padding creates space between the element content and its border.' },
    ],
  },
  {
    id: 'q-js',
    title: 'JavaScript ES6+ Sprint',
    category: 'JavaScript',
    difficulty: 'Intermediate',
    durationSeconds: 360,
    description: 'Deep dive into closures, promises, async/await, array methods, and DOM manipulation.',
    scheduledDate: 'Available Now',
    createdBy: 'u-admin',
    questions: [
      { id: 'js-1', text: 'Which keyword declares a block-scoped variable whose reference cannot be reassigned?', options: ['var', 'let', 'const', 'static'], correctIndex: 2, explanation: 'const creates a block-scoped binding that cannot be reassigned after initialization.' },
      { id: 'js-2', text: 'What is the output of: typeof null ?', options: ['"null"', '"undefined"', '"object"', '"boolean"'], correctIndex: 2, explanation: 'In JavaScript, typeof null returns "object" due to a historic quirk.' },
      { id: 'js-3', text: 'Which Array method creates a new array with all elements that pass a test?', options: ['map()', 'forEach()', 'filter()', 'reduce()'], correctIndex: 2, explanation: 'filter() returns a shallow copy of the array containing only elements that pass the callback test.' },
      { id: 'js-4', text: 'What does "async" before a function declaration ensure?', options: ['The function runs on a separate CPU thread', 'The function always returns a Promise', 'The function executes synchronously', 'The function cannot throw errors'], correctIndex: 1, explanation: 'An async function always wraps its return value in a Promise.' },
      { id: 'js-5', text: 'Which operator checks both value and type equality without type coercion?', options: ['==', '=', '===', '!=='], correctIndex: 2, explanation: 'Strict equality (===) compares both value and type without implicit conversion.' },
      { id: 'js-6', text: 'How do you convert a JavaScript object into a JSON string?', options: ['JSON.parse()', 'JSON.stringify()', 'Object.toJSON()', 'JSON.encode()'], correctIndex: 1, explanation: 'JSON.stringify(obj) serializes a JavaScript value or object to a JSON-formatted string.' },
      { id: 'js-7', text: 'Which method attaches an event handler to a DOM element?', options: ['attachEvent()', 'addEventListener()', 'onEvent()', 'bindEvent()'], correctIndex: 1, explanation: 'element.addEventListener(event, handler) is the standard way to listen for DOM events.' },
      { id: 'js-8', text: 'What does the spread operator (...) do on an array?', options: ['Deletes elements', 'Expands iterable elements into individual items', 'Sorts the array', 'Converts to string'], correctIndex: 1, explanation: 'The spread syntax (...) expands an iterable like an array into places where multiple elements are expected.' },
      { id: 'js-9', text: 'Which Promise method waits for all promises in an array to resolve?', options: ['Promise.any()', 'Promise.race()', 'Promise.all()', 'Promise.resolve()'], correctIndex: 2, explanation: 'Promise.all() fulfills when all input promises fulfill, or rejects if any rejects.' },
      { id: 'js-10', text: 'What is a closure in JavaScript?', options: ['A loop that never ends', 'A function bundled with its lexical scope', 'A way to close browser tabs', 'A syntax error'], correctIndex: 1, explanation: 'A closure allows an inner function to access variables from an outer function even after the outer function has returned.' },
    ],
  },
  {
    id: 'q-python',
    title: 'Python Fundamentals',
    category: 'Python',
    difficulty: 'Beginner',
    durationSeconds: 300,
    description: 'Core Python syntax, data structures, list comprehensions, and functions.',
    scheduledDate: 'Available Now',
    createdBy: 'u-admin',
    questions: [
      { id: 'py-1', text: 'Which data type in Python is immutable?', options: ['list', 'dict', 'set', 'tuple'], correctIndex: 3, explanation: 'Tuples are immutable sequences in Python, whereas lists, dicts, and sets are mutable.' },
      { id: 'py-2', text: 'What keyword is used to define a function in Python?', options: ['function', 'func', 'def', 'define'], correctIndex: 2, explanation: 'Python functions are defined using the "def" keyword.' },
      { id: 'py-3', text: 'What is the output of len("Quizzo")?', options: ['5', '6', '7', 'Error'], correctIndex: 1, explanation: '"Quizzo" has 6 characters: Q-u-i-z-z-o.' },
      { id: 'py-4', text: 'Which operator is used for floor (integer) division in Python?', options: ['/', '//', '%', '**'], correctIndex: 1, explanation: '// performs floor division, returning the largest integer less than or equal to the quotient.' },
      { id: 'py-5', text: 'How do you start a single-line comment in Python?', options: ['//', '/*', '#', '--'], correctIndex: 2, explanation: 'Python uses the hash symbol (#) for single-line comments.' },
      { id: 'py-6', text: 'Which keyword is used to handle exceptions in Python?', options: ['catch', 'except', 'error', 'handle'], correctIndex: 1, explanation: 'Python uses try...except blocks for exception handling.' },
      { id: 'py-7', text: 'What is the output of 2 ** 3 in Python?', options: ['5', '6', '8', '9'], correctIndex: 2, explanation: '** is the exponentiation operator, so 2 ** 3 equals 8.' },
      { id: 'py-8', text: 'Which method adds a single item to the end of a Python list?', options: ['add()', 'push()', 'append()', 'insert()'], correctIndex: 2, explanation: 'list.append(item) adds an element to the end of the list.' },
      { id: 'py-9', text: 'What does [x*2 for x in range(3)] evaluate to?', options: ['[2, 4, 6]', '[0, 2, 4]', '[0, 1, 2]', '[1, 2, 3]'], correctIndex: 1, explanation: 'range(3) produces 0, 1, 2, so doubling each yields [0, 2, 4].' },
      { id: 'py-10', text: 'Which collection in Python stores unique elements with no duplicates?', options: ['list', 'tuple', 'set', 'string'], correctIndex: 2, explanation: 'A set is an unordered collection of unique elements.' },
    ],
  },
  {
    id: 'q-gk',
    title: 'Tech & Computer Science GK',
    category: 'General Tech',
    difficulty: 'Mixed',
    durationSeconds: 300,
    description: 'Networking, databases, OS concepts, and general technology trivia.',
    scheduledDate: 'Available Now',
    createdBy: 'u-admin',
    questions: [
      { id: 'gk-1', text: 'What does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Transmission Text Program', 'Hyperlink Tracking Terminal Process', 'Host Transfer Transport Protocol'], correctIndex: 0, explanation: 'HTTP stands for HyperText Transfer Protocol.' },
      { id: 'gk-2', text: 'Which protocol is used for real-time bidirectional communication over a single TCP connection?', options: ['FTP', 'SMTP', 'WebSocket', 'POP3'], correctIndex: 2, explanation: 'WebSocket enables full-duplex, real-time communication between client and server.' },
      { id: 'gk-3', text: 'In SQL, which command is used to retrieve data from a database?', options: ['GET', 'FETCH', 'SELECT', 'PULL'], correctIndex: 2, explanation: 'The SELECT statement queries and retrieves rows from database tables.' },
      { id: 'gk-4', text: 'Which data structure follows LIFO (Last In, First Out)?', options: ['Queue', 'Stack', 'Linked List', 'Hash Table'], correctIndex: 1, explanation: 'A Stack pushes and pops elements from the top, following Last-In, First-Out order.' },
      { id: 'gk-5', text: 'What is the default port for HTTPS?', options: ['80', '21', '443', '8080'], correctIndex: 2, explanation: 'HTTPS traffic uses port 443 by default.' },
      { id: 'gk-6', text: 'What does CPU stand for?', options: ['Central Processing Unit', 'Computer Personal Unit', 'Core Program Utility', 'Central Program Unit'], correctIndex: 0, explanation: 'CPU stands for Central Processing Unit.' },
      { id: 'gk-7', text: 'Which Git command stages changes for the next commit?', options: ['git push', 'git commit', 'git add', 'git status'], correctIndex: 2, explanation: 'git add adds file changes to the staging area before committing.' },
      { id: 'gk-8', text: 'Which data structure uses FIFO (First In, First Out)?', options: ['Stack', 'Queue', 'Tree', 'Graph'], correctIndex: 1, explanation: 'A Queue processes elements in First-In, First-Out order.' },
      { id: 'gk-9', text: 'What does DNS translate domain names into?', options: ['MAC addresses', 'IP addresses', 'HTML files', 'Port numbers'], correctIndex: 1, explanation: 'DNS (Domain Name System) resolves human-readable domain names into IP addresses.' },
      { id: 'gk-10', text: 'Which HTTP status code means "Not Found"?', options: ['200', '301', '403', '404'], correctIndex: 3, explanation: 'HTTP 404 indicates that the requested resource could not be found on the server.' },
    ],
  },
];

const seedAttempts = [
  {
    id: 'att-1',
    userId: 'u-rahul',
    userName: 'Rahul Verma',
    quizId: 'q-html',
    quizTitle: 'HTML5 Mastery',
    category: 'HTML',
    mode: 'solo',
    score: 95,
    correctCount: 9,
    totalQuestions: 10,
    percentage: 90,
    timeTakenSeconds: 110,
    answers: [1, 2, 1, 2, 1, 2, 1, 1, 1, 0],
    createdAt: '2026-06-20T10:15:00.000Z',
  },
  {
    id: 'att-2',
    userId: 'u-rahul',
    userName: 'Rahul Verma',
    quizId: 'q-css',
    quizTitle: 'CSS3, Flexbox & Grid',
    category: 'CSS',
    mode: 'solo',
    score: 85,
    correctCount: 8,
    totalQuestions: 10,
    percentage: 80,
    timeTakenSeconds: 132,
    answers: [2, 1, 2, 1, 2, 1, 2, 2, 0, 0],
    createdAt: '2026-06-22T14:30:00.000Z',
  },
  {
    id: 'att-3',
    userId: 'u-aman',
    userName: 'Aman Sharma',
    quizId: 'q-js',
    quizTitle: 'JavaScript ES6+ Sprint',
    category: 'JavaScript',
    mode: 'live',
    score: 90,
    correctCount: 9,
    totalQuestions: 10,
    percentage: 90,
    timeTakenSeconds: 145,
    answers: [2, 2, 2, 1, 2, 1, 1, 1, 2, 0],
    createdAt: '2026-06-23T16:00:00.000Z',
  },
  {
    id: 'att-4',
    userId: 'u-priya',
    userName: 'Priya Singh',
    quizId: 'q-python',
    quizTitle: 'Python Fundamentals',
    category: 'Python',
    mode: 'solo',
    score: 88,
    correctCount: 9,
    totalQuestions: 10,
    percentage: 90,
    timeTakenSeconds: 120,
    answers: [3, 2, 1, 1, 2, 1, 2, 2, 1, 0],
    createdAt: '2026-06-24T11:20:00.000Z',
  },
];

const seedNotifications = [
  {
    id: 'n-1',
    title: 'Real-Time Live Mode Ready',
    message: 'Host or join a live quiz room with instant leaderboard updates!',
    type: 'info',
    createdAt: '2026-06-25T08:00:00.000Z',
  },
  {
    id: 'n-2',
    title: '10 Questions Per Quiz Added',
    message: 'All quizzes now have 10 curated questions with explanations.',
    type: 'quiz',
    createdAt: '2026-06-24T09:30:00.000Z',
  },
  {
    id: 'n-3',
    title: 'Leaderboard Updated',
    message: 'Rahul Verma is currently leading with 95 pts.',
    type: 'trophy',
    createdAt: '2026-06-22T15:00:00.000Z',
  },
];

module.exports = {
  hashPassword,
  verifyPassword,
  isStrongPassword,
  seedUsers,
  seedQuizzes,
  seedAttempts,
  seedNotifications,
};
