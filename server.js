const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DB_FILE = path.join(__dirname, 'data.json');

// --- Password Hashing ---
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const keyBuf = Buffer.from(key, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(keyBuf, derived);
}

// --- Persistent JSON Database ---
function loadDB() {
  if (fs.existsSync(DB_FILE)) {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  }
  const initial = {
    secret: crypto.randomBytes(32).toString('hex'),
    paymentSettings: {
      jazzcashNumber: '0300-0000000 (Demo)',
      easypaisaNumber: '0345-0000000 (Demo)',
      accountTitle: 'PK55 Demo Merchant'
    },
    providers: [
      {
        id: 'aggregator-demo',
        name: 'Sample Game Aggregator',
        apiUrl: 'https://api.example-aggregator.com/v1',
        merchantId: 'MERCHANT_001',
        secretKey: 'demo_secret_key_change_me',
        enabled: false
      }
    ],
    walletRequests: [],
    processedTx: {},
    users: {
      admin: {
        id: 'admin',
        username: 'admin',
        phone: '03000000000',
        passwordHash: hashPassword('admin123'),
        isAdmin: true,
        balance: 50000.0,
        vipLevel: 9,
        rewardsLeft: 0,
        referralCode: 'ADMIN-001',
        favorites: ['flyrush'],
        transactions: [
          { id: 'INIT-A', type: 'SYSTEM', detail: 'Admin Account Initialized', amount: 50000, time: new Date().toLocaleTimeString() }
        ]
      },
      player1: {
        id: 'player1',
        username: 'player1',
        phone: '03001234567',
        passwordHash: hashPassword('123456'),
        isAdmin: false,
        balance: 1500.0,
        vipLevel: 2,
        rewardsLeft: 13,
        referralCode: 'PK55-1001',
        favorites: ['aviasky', 'emerald'],
        transactions: [
          { id: 'INIT-P', type: 'WELCOME_BONUS', detail: 'Demo Credit', amount: 1500, time: new Date().toLocaleTimeString() }
        ]
      }
    }
  };
  fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
  return initial;
}

let db = loadDB();
function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

// --- Auth Tokens ---
function createToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + 7 * 86400000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', db.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', db.secret).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (Date.now() > data.exp) return null;
  return db.users[data.u] || null;
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const user = verifyToken(token);
  if (!user) return res.status(401).json({ error: 'براہ کرم پہلے لاگ ان کریں (Login required).' });
  req.user = user;
  next();
}

function adminRequired(req, res, next) {
  authRequired(req, res, () => {
    if (!req.user.isAdmin) return res.status(403).json({ error: 'صرف Admin رسائی کی اجازت ہے۔' });
    next();
  });
}

function sanitizeUser(u) {
  return {
    username: u.username,
    phone: u.phone || '',
    isAdmin: Boolean(u.isAdmin),
    balance: Number(u.balance.toFixed(2)),
    vipLevel: u.vipLevel,
    rewardsLeft: u.rewardsLeft,
    referralCode: u.referralCode,
    favorites: u.favorites
  };
}

function addTx(user, type, detail, amount) {
  user.transactions.unshift({
    id: crypto.randomUUID().slice(0, 6).toUpperCase(),
    type,
    detail,
    amount: Number(amount.toFixed(2)),
    time: new Date().toLocaleTimeString()
  });
  if (user.transactions.length > 50) user.transactions.pop();
}

const gamesCatalog = [
  { id: 'flyrush', title: 'FlyRush', sub: 'CrashEngine', cat: 'hot', tag: 'LIVE', bg: 'linear-gradient(135deg,#0f172a,#b91c1c)', icon: '🚀' },
  { id: 'aviasky', title: 'AviaSky', sub: 'AeroStudio', cat: 'hot', tag: 'HOT', bg: 'linear-gradient(135deg,#f97316,#7c2d12)', icon: '🛩️' },
  { id: 'redjet', title: 'RedJet 2x', sub: 'TurboPlay', cat: 'hot', tag: 'NEW', bg: 'linear-gradient(135deg,#991b1b,#111827)', icon: '✈️' },
  { id: 'emerald', title: 'Emerald Gems', sub: 'SlotStudio', cat: 'slots', tag: 'GEM', bg: 'linear-gradient(135deg,#065f46,#064e3b)', icon: '💎' },
  { id: 'royal777', title: 'Royal 777', sub: 'SlotStudio', cat: 'slots', tag: 'HOT', bg: 'linear-gradient(135deg,#7e22ce,#3b0764)', icon: '🎰' },
  { id: 'teenpatti', title: 'Teen Patti', sub: 'CardRoom', cat: 'cards', tag: 'PK', bg: 'linear-gradient(135deg,#1d4ed8,#1e293b)', icon: '🃏' },
  { id: 'dragon', title: 'Dragon Tiger', sub: 'CardRoom', cat: 'cards', tag: 'LIVE', bg: 'linear-gradient(135deg,#b45309,#451a03)', icon: '🐉' },
  { id: 'ocean', title: 'Ocean King', sub: 'FishLab', cat: 'fish', tag: '2X', bg: 'linear-gradient(135deg,#0284c7,#0c4a6e)', icon: '🐠' },
  { id: 'olympus', title: 'Golden Spin', sub: 'WheelLab', cat: 'slots', tag: '10X', bg: 'linear-gradient(135deg,#ca8a04,#422006)', icon: '🎡' }
];

// ================= AUTH API =================
app.post('/api/auth/register', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');

  if (username.length < 3 || !/^[a-z0-9_]+$/.test(username)) {
    return res.status(400).json({ error: 'یوزر نام کم از کم 3 حروف/نمبرز کا ہو۔' });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: 'پاس ورڈ کم از کم 4 حروف کا ہو۔' });
  }
  if (db.users[username]) {
    return res.status(409).json({ error: 'یہ یوزر نام پہلے سے موجود ہے۔' });
  }

  db.users[username] = {
    id: username,
    username,
    phone,
    passwordHash: hashPassword(password),
    isAdmin: false,
    balance: 1500.0,
    vipLevel: 1,
    rewardsLeft: 13,
    referralCode: `PK55-${crypto.randomInt(1000, 9999)}`,
    favorites: ['flyrush'],
    transactions: [
      { id: 'SIGNUP', type: 'WELCOME_BONUS', detail: 'Signup Welcome Bonus', amount: 1500, time: new Date().toLocaleTimeString() }
    ]
  };
  saveDB();

  res.json({ token: createToken(username), user: sanitizeUser(db.users[username]) });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.users[username];

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'غلط یوزر نام یا پاس ورڈ۔' });
  }
  res.json({ token: createToken(username), user: sanitizeUser(user) });
});

app.get('/api/auth/me', authRequired, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

// ================= LOBBY, WALLET & REWARDS API =================
app.get('/api/games', (req, res) => {
  res.json({ games: gamesCatalog });
});

app.post('/api/favorites/toggle', authRequired, (req, res) => {
  const { gameId } = req.body;
  const idx = req.user.favorites.indexOf(gameId);
  if (idx >= 0) req.user.favorites.splice(idx, 1);
  else req.user.favorites.push(gameId);
  saveDB();
  res.json({ favorites: req.user.favorites });
});

app.get('/api/wallet/info', authRequired, (req, res) => {
  const myRequests = (db.walletRequests || []).filter(r => r.username === req.user.username).slice(0, 15);
  res.json({ paymentSettings: db.paymentSettings, requests: myRequests });
});

app.post('/api/wallet/request', authRequired, (req, res) => {
  const { type, method, accountNumber, accountTitle, tid, amount } = req.body;
  const amt = Number(amount);

  if (!['DEPOSIT', 'WITHDRAW'].includes(type)) return res.status(400).json({ error: 'Invalid request type' });
  if (!['JazzCash', 'Easypaisa'].includes(method)) return res.status(400).json({ error: 'JazzCash یا Easypaisa منتخب کریں۔' });
  if (!Number.isFinite(amt) || amt < 100 || amt > 100000) return res.status(400).json({ error: 'رقم 100 سے 100,000 کے درمیان ہو۔' });
  if (!accountNumber || String(accountNumber).trim().length < 10) return res.status(400).json({ error: 'درست اکاؤنٹ نمبر درج کریں۔' });
  if (type === 'DEPOSIT' && (!tid || String(tid).trim().length < 4)) return res.status(400).json({ error: 'Transaction ID (TID) درج کریں۔' });

  if (type === 'WITHDRAW') {
    if (req.user.balance < amt) return res.status(400).json({ error: 'آپ کا بیلنس ناکافی ہے۔' });
    req.user.balance -= amt; // Hold balance until Admin reviews
    addTx(req.user, 'WITHDRAW_HOLD', `${method} (${accountNumber})`, -amt);
  }

  const item = {
    id: 'REQ-' + crypto.randomUUID().slice(0, 6).toUpperCase(),
    username: req.user.username,
    type,
    method,
    accountNumber: String(accountNumber).trim(),
    accountTitle: String(accountTitle || '').trim(),
    tid: String(tid || '').trim(),
    amount: amt,
    status: 'PENDING',
    createdAt: new Date().toLocaleString()
  };
  db.walletRequests.unshift(item);
  saveDB();

  res.json({ message: 'درخواست جمع ہو گئی ہے (Admin منظوری کا انتظار ہے)۔', request: item, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/rewards/claim', authRequired, (req, res) => {
  if (req.user.rewardsLeft <= 0) return res.status(400).json({ error: 'تمام انعامات حاصل ہو چکے ہیں۔' });
  req.user.rewardsLeft -= 1;
  req.user.balance += 200;
  addTx(req.user, 'DAILY_REWARD', 'Daily Pack', 200);
  saveDB();
  res.json({ balance: Number(req.user.balance.toFixed(2)), rewardsLeft: req.user.rewardsLeft });
});

app.get('/api/transactions', authRequired, (req, res) => {
  res.json({ transactions: req.user.transactions });
});

// ================= ALL 9 PLAYABLE GAME ENGINES =================
const activeCrashRounds = new Map();
function getCrashMult(startTime) {
  return Number(Math.pow(1.18, Math.max(0, (Date.now() - startTime) / 1000)).toFixed(2));
}

app.post('/api/games/crash/start', authRequired, (req, res) => {
  const bet = Number(req.body.bet);
  const gameId = String(req.body.gameId || 'flyrush');
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  saveDB();
  const r = crypto.randomInt(1, 10000) / 10000;
  const crashPoint = Math.min(30.0, Math.max(1.05, Number((0.97 / (1 - r)).toFixed(2))));
  const roundId = crypto.randomUUID();
  activeCrashRounds.set(roundId, { id: roundId, username: req.user.username, gameId, bet, crashPoint, startTime: Date.now(), settled: false });
  res.json({ roundId, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/games/crash/tick', authRequired, (req, res) => {
  const round = activeCrashRounds.get(req.body.roundId);
  if (!round || round.username !== req.user.username) return res.status(404).json({ error: 'Round not found' });
  const mult = getCrashMult(round.startTime);
  if (mult >= round.crashPoint) {
    if (!round.settled) {
      round.settled = true;
      addTx(req.user, round.gameId.toUpperCase(), `Crashed @ ${round.crashPoint}x`, -round.bet);
      saveDB();
    }
    return res.json({ crashed: true, mult: round.crashPoint, crashPoint: round.crashPoint, balance: Number(req.user.balance.toFixed(2)) });
  }
  res.json({ crashed: false, mult });
});

app.post('/api/games/crash/cashout', authRequired, (req, res) => {
  const round = activeCrashRounds.get(req.body.roundId);
  if (!round || round.username !== req.user.username) return res.status(404).json({ error: 'Round not found' });
  if (round.settled) return res.status(400).json({ error: 'Round finished' });

  const mult = getCrashMult(round.startTime);
  round.settled = true;
  if (mult >= round.crashPoint) {
    addTx(req.user, round.gameId.toUpperCase(), `Crashed @ ${round.crashPoint}x`, -round.bet);
    saveDB();
    return res.json({ won: false, crashPoint: round.crashPoint, balance: Number(req.user.balance.toFixed(2)) });
  }
  const payout = Number((round.bet * mult).toFixed(2));
  req.user.balance += payout;
  addTx(req.user, round.gameId.toUpperCase(), `Cashout @ ${mult}x`, payout - round.bet);
  saveDB();
  res.json({ won: true, mult, payout, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/games/slots/spin', authRequired, (req, res) => {
  const bet = Number(req.body.bet);
  const gameId = String(req.body.gameId || 'emerald');
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  const pool = gameId === 'royal777' ? ['7️⃣', '🔔', '🍒', '🍒', '🍋', '🍋', '⭐', '⭐'] : ['💎', '🍀', '🔔', '🔔', '🍋', '🍋', '🪙', '🪙'];
  const reels = [0, 1, 2].map(() => pool[crypto.randomInt(0, pool.length)]);
  let multiplier = 0;
  if (reels[0] === reels[1] && reels[1] === reels[2]) multiplier = (reels[0] === '7️⃣' || reels[0] === '💎') ? 15 : 5;
  else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) multiplier = 1.5;

  const payout = Number((bet * multiplier).toFixed(2));
  req.user.balance += payout;
  addTx(req.user, gameId.toUpperCase(), `${reels.join(' ')} (${multiplier}x)`, payout - bet);
  saveDB();
  res.json({ reels, won: payout > 0, multiplier, payout, balance: Number(req.user.balance.toFixed(2)) });
});

const SUITS = ['♠', '♥', '♦', '♣'], RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], R_LBL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
function drawDeck(n) {
  const d = [];
  for (const s of SUITS) for (const v of RANKS) d.push({ s, v, label: `${R_LBL[v] || v}${s}` });
  for (let i = d.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d.slice(0, n);
}
function evalTP(cards) {
  const v = cards.map(c => c.v).sort((a, b) => b - a);
  const same = cards[0].s === cards[1].s && cards[1].s === cards[2].s;
  const seq = (v[0] - 1 === v[1] && v[1] - 1 === v[2]) || (v[0] === 14 && v[1] === 3 && v[2] === 2);
  const hi = (v[0] === 14 && v[1] === 3 && v[2] === 2) ? 3 : v[0];
  if (v[0] === v[1] && v[1] === v[2]) return { name: 'Trail', score: [6, v[0]] };
  if (same && seq) return { name: 'Pure Seq', score: [5, hi] };
  if (seq) return { name: 'Sequence', score: [4, hi] };
  if (same) return { name: 'Color', score: [3, ...v] };
  if (v[0] === v[1] || v[1] === v[2]) return { name: 'Pair', score: [2, v[1], v[0] === v[1] ? v[2] : v[0]] };
  return { name: 'High Card', score: [1, ...v] };
}
function cmpScores(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0) ? 1 : -1;
  return 0;
}

app.post('/api/games/teenpatti/play', authRequired, (req, res) => {
  const bet = Number(req.body.bet);
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  const cards = drawDeck(6), p = cards.slice(0, 3), d = cards.slice(3, 6);
  const pe = evalTP(p), de = evalTP(d), cmp = cmpScores(pe.score, de.score);
  const payout = cmp > 0 ? Number((bet * 1.95).toFixed(2)) : (cmp === 0 ? bet : 0);
  req.user.balance += payout;
  const result = cmp > 0 ? 'WIN' : (cmp === 0 ? 'TIE' : 'LOSS');
  addTx(req.user, 'TEEN_PATTI', `${pe.name} vs ${de.name}`, payout - bet);
  saveDB();
  res.json({ playerHand: p.map(c => c.label), dealerHand: d.map(c => c.label), playerRank: pe.name, dealerRank: de.name, result, payout, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/games/dragontiger/play', authRequired, (req, res) => {
  const bet = Number(req.body.bet), pick = req.body.pick;
  if (!['dragon', 'tiger', 'tie'].includes(pick)) return res.status(400).json({ error: 'Invalid pick' });
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  const [dc, tc] = drawDeck(2);
  const dv = dc.v === 14 ? 1 : dc.v, tv = tc.v === 14 ? 1 : tc.v;
  const winner = dv > tv ? 'dragon' : (tv > dv ? 'tiger' : 'tie');
  let payout = pick === winner ? (pick === 'tie' ? bet * 8 : bet * 1.95) : (winner === 'tie' ? bet * 0.5 : 0);
  payout = Number(payout.toFixed(2));
  req.user.balance += payout;
  addTx(req.user, 'DRAGON_TIGER', `${dc.label} vs ${tc.label}`, payout - bet);
  saveDB();
  res.json({ dragonCard: dc.label, tigerCard: tc.label, winner, payout, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/games/fishing/shoot', authRequired, (req, res) => {
  const bet = Number(req.body.bet), target = req.body.target;
  const table = { small: { c: 58, m: 1.6, l: '🐠 Reef Fish' }, shark: { c: 29, m: 3.2, l: '🦈 Golden Shark' }, whale: { c: 11, m: 8.5, l: '🐳 Boss Whale' } };
  if (!table[target]) return res.status(400).json({ error: 'Invalid target' });
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  const hit = crypto.randomInt(1, 101) <= table[target].c;
  const payout = hit ? Number((bet * table[target].m).toFixed(2)) : 0;
  req.user.balance += payout;
  addTx(req.user, 'OCEAN_KING', `${table[target].l} (${hit ? 'CAUGHT' : 'MISS'})`, payout - bet);
  saveDB();
  res.json({ hit, target: table[target].l, payout, balance: Number(req.user.balance.toFixed(2)) });
});

app.post('/api/games/wheel/spin', authRequired, (req, res) => {
  const bet = Number(req.body.bet);
  if (!Number.isFinite(bet) || bet < 10 || bet > 20000) return res.status(400).json({ error: 'Bet must be 10 - 20,000 Rs' });
  if (req.user.balance < bet) return res.status(400).json({ error: 'بیلنس ناکافی ہے۔' });

  req.user.balance -= bet;
  const segs = [0, 0.5, 1.5, 0, 2, 1.2, 5, 10];
  const multiplier = segs[crypto.randomInt(0, segs.length)];
  const payout = Number((bet * multiplier).toFixed(2));
  req.user.balance += payout;
  addTx(req.user, 'GOLDEN_SPIN', `Wheel ${multiplier}x`, payout - bet);
  saveDB();
  res.json({ multiplier, payout, balance: Number(req.user.balance.toFixed(2)) });
});

// ================= THIRD-PARTY SEAMLESS PROVIDER API =================
app.post('/api/provider/:providerId/seamless', (req, res) => {
  const provider = (db.providers || []).find(p => p.id === req.params.providerId && p.enabled);
  if (!provider) return res.status(404).json({ error: 'Provider not active' });

  const sig = req.headers['x-provider-signature'] || '';
  const expected = crypto.createHmac('sha256', provider.secretKey).update(JSON.stringify(req.body)).digest('hex');
  if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Invalid provider signature' });
  }

  const { action, username, amount, txId, gameCode } = req.body;
  const user = db.users[String(username || '').toLowerCase()];
  if (!user) return res.status(404).json({ error: 'User not found' });

  if (txId && db.processedTx[txId]) {
    return res.json({ status: 'OK', balance: Number(user.balance.toFixed(2)), duplicate: true });
  }
  const amt = Number(amount || 0);

  if (action === 'balance') return res.json({ status: 'OK', balance: Number(user.balance.toFixed(2)) });
  if (action === 'bet') {
    if (amt <= 0 || user.balance < amt) return res.status(400).json({ error: 'Insufficient balance' });
    user.balance -= amt;
    if (txId) db.processedTx[txId] = true;
    addTx(user, 'PROVIDER_BET', `${provider.name} (${gameCode || 'game'})`, -amt);
    saveDB();
    return res.json({ status: 'OK', balance: Number(user.balance.toFixed(2)) });
  }
  if (action === 'win' || action === 'rollback') {
    if (amt < 0) return res.status(400).json({ error: 'Invalid amount' });
    user.balance += amt;
    if (txId) db.processedTx[txId] = true;
    addTx(user, `PROVIDER_${action.toUpperCase()}`, `${provider.name} (${gameCode || 'game'})`, amt);
    saveDB();
    return res.json({ status: 'OK', balance: Number(user.balance.toFixed(2)) });
  }
  res.status(400).json({ error: 'Unsupported action' });
});

// ================= ADMIN PANEL API =================
app.get('/api/admin/dashboard', adminRequired, (req, res) => {
  const usersList = Object.values(db.users).map(sanitizeUser);
  res.json({
    users: usersList,
    walletRequests: db.walletRequests || [],
    providers: db.providers || [],
    paymentSettings: db.paymentSettings
  });
});

app.post('/api/admin/wallet/review', adminRequired, (req, res) => {
  const { requestId, decision } = req.body;
  if (!['APPROVED', 'REJECTED'].includes(decision)) return res.status(400).json({ error: 'Invalid decision' });
  const item = (db.walletRequests || []).find(r => r.id === requestId);
  if (!item || item.status !== 'PENDING') return res.status(404).json({ error: 'Pending request not found' });

  const targetUser = db.users[item.username];
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  item.status = decision;
  item.reviewedAt = new Date().toLocaleString();

  if (item.type === 'DEPOSIT' && decision === 'APPROVED') {
    targetUser.balance += item.amount;
    addTx(targetUser, 'DEPOSIT_APPROVED', `${item.method} TID:${item.tid}`, item.amount);
  } else if (item.type === 'WITHDRAW' && decision === 'REJECTED') {
    targetUser.balance += item.amount;
    addTx(targetUser, 'WITHDRAW_REFUND', `${item.id} Rejected`, item.amount);
  }
  saveDB();
  res.json({ message: `Request ${decision}`, request: item });
});

app.post('/api/admin/payment-settings', adminRequired, (req, res) => {
  const { jazzcashNumber, easypaisaNumber, accountTitle } = req.body;
  db.paymentSettings = {
    jazzcashNumber: String(jazzcashNumber || ''),
    easypaisaNumber: String(easypaisaNumber || ''),
    accountTitle: String(accountTitle || '')
  };
  saveDB();
  res.json({ message: 'Payment numbers updated.', paymentSettings: db.paymentSettings });
});

app.post('/api/admin/providers', adminRequired, (req, res) => {
  const { id, name, apiUrl, merchantId, secretKey, enabled } = req.body;
  if (!id || !name || !apiUrl || !secretKey) return res.status(400).json({ error: 'Missing required fields' });
  const rec = { id: String(id).trim(), name: String(name).trim(), apiUrl: String(apiUrl).trim(), merchantId: String(merchantId || ''), secretKey: String(secretKey), enabled: Boolean(enabled) };
  const idx = db.providers.findIndex(p => p.id === rec.id);
  if (idx >= 0) db.providers[idx] = rec; else db.providers.push(rec);
  saveDB();
  res.json({ message: 'Provider saved.', providers: db.providers });
});

app.delete('/api/admin/providers/:id', adminRequired, (req, res) => {
  db.providers = db.providers.filter(p => p.id !== req.params.id);
  saveDB();
  res.json({ providers: db.providers });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`PK55 Complete Server running on http://localhost:${PORT}`));