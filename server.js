require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cors = require('cors');
const Stripe = require('stripe');

const DB_PATH = path.join(__dirname, 'db.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY || '');
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// Create uploads directory if it doesn't exist
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function loadDB() {
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const data = JSON.parse(raw);
    return {
      users: data.users || {},
      listings: data.listings || [],
      orders: data.orders || [],
      sessions: data.sessions || {},
      mediaHashes: data.mediaHashes || {},
      logs: data.logs || []
    };
  } catch (err) {
    return { users: {}, listings: [], orders: [], sessions: {}, mediaHashes: {}, logs: [] };
  }
}

function saveDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

const app = express();
app.use(cors());
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; },
  limit: '50mb'
}));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname)));
app.use('/uploads', express.static(UPLOADS_DIR));

// Utils
function createToken() {
  return crypto.randomBytes(24).toString('hex');
}

function sanitizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Routes
app.post('/api/signup', (req, res) => {
  const { username, email, password, role } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const db = loadDB();
  const key = sanitizeEmail(email);
  if (db.users[key]) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const salt = bcrypt.genSaltSync(10);
  const hash = bcrypt.hashSync(password, salt);

  db.users[key] = {
    username: username.trim(),
    email: key,
    passwordHash: hash,
    role: role || 'buyer',
    createdAt: new Date().toISOString()
  };

  // create session token
  const token = createToken();
  db.sessions[token] = key;
  saveDB(db);

  res.json({ message: 'Account created', token, user: { username: db.users[key].username, email: key, role: db.users[key].role } });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Missing credentials' });

  const db = loadDB();
  const key = sanitizeEmail(email);
  const user = db.users[key];
  if (!user) return res.status(404).json({ error: 'User not found' });

  const ok = bcrypt.compareSync(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Invalid password' });

  const token = createToken();
  db.sessions[token] = key;
  saveDB(db);

  res.json({ message: 'Login successful', token, user: { username: user.username, email: user.email, role: user.role } });
});

function requireAuth(req, res, next) {
  const header = req.headers['authorization'] || '';
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return res.status(401).json({ error: 'Missing or invalid auth token' });
  const token = parts[1];
  const db = loadDB();
  const email = db.sessions[token];
  if (!email) return res.status(401).json({ error: 'Invalid session' });
  req.user = db.users[email];
  next();
}

// File upload endpoint - accepts base64 or binary
app.post('/api/upload', requireAuth, (req, res) => {
  try {
    const { files } = req.body;
    if (!files || !Array.isArray(files)) {
      return res.status(400).json({ error: 'No files provided' });
    }

    const db = loadDB();
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm'];
    const maxBytes = 50 * 1024 * 1024; // 50MB

    const urls = [];
    for (let i = 0; i < files.length; i++) {
      const fileData = files[i];
      if (!fileData || typeof fileData !== 'string') continue;
      const matches = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (!matches) {
        // if it's already a URL, accept it
        urls.push(fileData);
        continue;
      }
      const mime = matches[1];
      const b64 = matches[2];
      if (!allowed.includes(mime)) continue;
      const buffer = Buffer.from(b64, 'base64');
      if (buffer.length > maxBytes) continue;

      // duplicate detection by hash
      const hash = crypto.createHash('sha256').update(buffer).digest('hex');
      if (db.mediaHashes && db.mediaHashes[hash]) {
        urls.push(db.mediaHashes[hash]);
        continue;
      }

      const ext = mime.includes('video') ? '.mp4' : mime.includes('image/png') ? '.png' : '.jpg';
      const filename = `upload-${Date.now()}-${i}${ext}`;
      const filepath = path.join(UPLOADS_DIR, filename);
      fs.writeFileSync(filepath, buffer);
      const url = `/uploads/${filename}`;
      urls.push(url);

      db.mediaHashes = db.mediaHashes || {};
      db.mediaHashes[hash] = url;
    }

    saveDB(db);
    res.json({ urls });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/order/:id/create-checkout-session', requireAuth, async (req, res) => {
  const db = loadDB();
  const order = findOrder(db, req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.buyer !== req.user.email) return res.status(403).json({ error: 'Only the buyer can pay for this order' });
  if (order.state !== 'reserved') return res.status(400).json({ error: 'Order is not in reserved state' });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Stripe secret key is not configured' });

  const listing = findListing(db, order.listingId);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: listing.title,
              description: `Purchase of ${listing.game} account`,
            },
            unit_amount: Math.round(order.price * 100),
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: `${BASE_URL}/?order_id=${order.id}&checkout=success`,
      cancel_url: `${BASE_URL}/?order_id=${order.id}&checkout=cancel`,
      metadata: {
        orderId: order.id,
        listingId: listing.id,
        buyerEmail: req.user.email,
      },
      customer_email: req.user.email,
    });
    res.json({ sessionId: session.id, url: session.url });
  } catch (err) {
    console.error('Stripe session creation error:', err);
    res.status(500).json({ error: 'Could not create Stripe checkout session' });
  }
});

app.post('/webhook', (req, res) => {
  const signature = req.headers['stripe-signature'];
  if (!STRIPE_WEBHOOK_SECRET) {
    return res.status(500).send('Webhook secret not configured');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, signature, STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const db = loadDB();
    const orderId = Number(session.metadata.orderId);
    const order = findOrder(db, orderId);
    if (order && order.state === 'reserved') {
      order.state = 'paid';
      order.payment = {
        method: 'stripe',
        amount: order.price,
        stripeSessionId: session.id,
        paidAt: new Date().toISOString(),
      };

      const listing = findListing(db, order.listingId);
      if (listing && listing.autoDeliver) {
        order.state = 'delivered';
        order.deliveredAt = new Date().toISOString();
        order.account = listing.account;
        listing.sold = true;
        listing.reserved = false;
      }
      saveDB(db);
    }
  }

  res.json({ received: true });
});

// Listing and order helpers and endpoints
function findListing(db, id) {
  return db.listings.find((l) => Number(l.id) === Number(id));
}

function findOrder(db, id) {
  return db.orders.find((o) => Number(o.id) === Number(id));
}

// Create a listing (seller or publisher)
app.post('/api/listings', requireAuth, (req, res) => {
  const db = loadDB();
  const user = req.user;
  if (!['seller', 'publisher'].includes(user.role)) return res.status(403).json({ error: 'Only sellers or publishers can create listings' });
  const { title, price, game, account, autoDeliver, media, rank, contact, contact2, description, accountNumber } = req.body;

  // Server-side validation
  if (!title || !price) return res.status(400).json({ error: 'Missing title or price' });
  const t = String(title).trim();
  if (t.length < 3 || t.length > 200) return res.status(400).json({ error: 'Title length must be 3-200 characters' });
  const p = Number(price);
  if (Number.isNaN(p) || p <= 0 || p > 100000) return res.status(400).json({ error: 'Invalid price' });
  const allowedRanks = ['Bronze','Silver','Gold','Platinum','Diamond'];
  const r = allowedRanks.includes(rank) ? rank : 'Bronze';

  const cleanMedia = Array.isArray(media) ? media.filter(m => typeof m === 'string' && (m.startsWith('/uploads/') || m.startsWith('http'))) : [];

  const createdAt = new Date().toISOString();

  // compute score: rank weight + recency bonus (newer gets small boost)
  const rankWeights = { 'Bronze': 10, 'Silver': 20, 'Gold': 30, 'Platinum': 40, 'Diamond': 50 };
  const rankScore = rankWeights[r] || 10;
  const recencyScore = 100 - 0; // placeholder, recent listings get full bonus
  const score = rankScore * 1000 + recencyScore;

  const listing = {
    id: Date.now(),
    seller: user.email,
    title: t,
    price: p,
    game: game || 'PUBG',
    account: account || {},
    media: cleanMedia.slice(0,8),
    rank: r,
    contact: contact || '',
    contact2: contact2 || '',
    description: description || '',
    accountNumber: accountNumber || '',
    autoDeliver: !!autoDeliver,
    reserved: false,
    sold: false,
    createdAt,
    score
  };

  db.listings.push(listing);
  saveDB(db);
  res.json(listing);
});

// Delete a listing (mark sold or remove) - only seller may delete
app.delete('/api/listings/:id', requireAuth, (req, res) => {
  const db = loadDB();
  const id = Number(req.params.id);
  const idx = (db.listings || []).findIndex(l => Number(l.id) === id);
  if (idx === -1) return res.status(404).json({ error: 'Listing not found' });
  const listing = db.listings[idx];
  if (listing.seller !== req.user.email) return res.status(403).json({ error: 'Only the seller can remove this listing' });

  // mark sold and remove from active listings
  listing.sold = true;
  // optionally keep listing in DB for history - here we remove it
  db.listings.splice(idx, 1);
  saveDB(db);
  res.json({ success: true });
});

// Public listings (no account details)
app.get('/api/listings', (req, res) => {
  const db = loadDB();
  let list = (db.listings || []).filter(l => !l.sold);

  // filtering
  if (req.query.game) list = list.filter(l => String(l.game).toLowerCase() === String(req.query.game).toLowerCase());
  if (req.query.rank) list = list.filter(l => String(l.rank).toLowerCase() === String(req.query.rank).toLowerCase());

  // map safe fields
  list = list.map((l) => ({ id: l.id, title: l.title, price: l.price, game: l.game, seller: l.seller, reserved: !!l.reserved, sold: !!l.sold, rank: l.rank, media: l.media || [], contact: l.contact || '', description: l.description || '', createdAt: l.createdAt }));

  // sorting: default by computed score, then by recency
  if (req.query.sort === 'rank') {
    const order = { 'Bronze': 10, 'Silver': 20, 'Gold': 30, 'Platinum': 40, 'Diamond': 50 };
    list.sort((a,b) => (order[b.rank]||0) - (order[a.rank]||0));
  } else if (req.query.sort === 'newest') {
    list.sort((a,b) => Number(new Date(b.createdAt)) - Number(new Date(a.createdAt)));
  } else {
    // sort by score if available, fallback to createdAt
    list.sort((a,b) => {
      const sa = (a.score || 0);
      const sb = (b.score || 0);
      if (sb !== sa) return sb - sa;
      return Number(new Date(b.createdAt)) - Number(new Date(a.createdAt));
    });
  }

  res.json(list);
});

// Listing details - reveal account only to seller or buyer after delivery
app.get('/api/listings/:id', (req, res) => {
  const db = loadDB();
  const listing = findListing(db, req.params.id);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });

  // check auth token to decide whether to reveal account details
  const header = req.headers['authorization'] || '';
  let reveal = false;
  if (header.startsWith('Bearer ')) {
    const token = header.split(' ')[1];
    const email = db.sessions[token];
    if (email) {
      if (email === listing.seller) reveal = true;
      // if buyer has a delivered order for this listing
      const order = (db.orders || []).find(o => o.listingId === listing.id && o.buyer === email && o.state === 'delivered');
      if (order) reveal = true;
    }
  }

  if (reveal) return res.json(listing);
  return res.json({ id: listing.id, title: listing.title, price: listing.price, game: listing.game, seller: listing.seller, reserved: !!listing.reserved, sold: !!listing.sold, createdAt: listing.createdAt });
});

// Place an order (reserve a listing)
app.post('/api/order', requireAuth, (req, res) => {
  const { listingId } = req.body;
  const db = loadDB();
  const listing = findListing(db, listingId);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });
  if (listing.reserved || listing.sold) return res.status(409).json({ error: 'Listing is already reserved or sold' });
  if (listing.seller === req.user.email) return res.status(400).json({ error: 'Sellers cannot buy their own listing' });

  const order = {
    id: Date.now(),
    listingId: listing.id,
    buyer: req.user.email,
    seller: listing.seller,
    price: listing.price,
    state: 'reserved',
    createdAt: new Date().toISOString()
  };

  listing.reserved = true;
  db.orders = db.orders || [];
  db.orders.push(order);
  saveDB(db);
  res.json(order);
});

// Pay for an order (simulated payment)
app.post('/api/order/:id/pay', requireAuth, (req, res) => {
  const db = loadDB();
  const order = findOrder(db, req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.buyer !== req.user.email) return res.status(403).json({ error: 'Only the buyer can pay for this order' });
  if (order.state !== 'reserved') return res.status(400).json({ error: 'Order is not in reserved state' });

  const method = req.body.method || 'credit';
  const feeSeller = Math.round(order.price * 0.06 * 100) / 100;
  const feeBuyer = Math.round(order.price * 0.06 * 100) / 100;
  const platformRevenue = Math.round((feeSeller + feeBuyer) * 100) / 100;

  order.state = 'paid';
  order.payment = { method, amount: order.price, feeSeller, feeBuyer, platformRevenue, paidAt: new Date().toISOString() };

  // auto-deliver if listing opted-in
  const listing = findListing(db, order.listingId);
  if (listing && listing.autoDeliver) {
    order.state = 'delivered';
    order.deliveredAt = new Date().toISOString();
    order.account = listing.account; // deliver credentials
    listing.sold = true;
    listing.reserved = false;
  }

  saveDB(db);
  res.json(order);
});

// Seller marks order delivered (reveals account to buyer)
app.post('/api/order/:id/deliver', requireAuth, (req, res) => {
  const db = loadDB();
  const order = findOrder(db, req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.seller !== req.user.email) return res.status(403).json({ error: 'Only the seller can mark delivered' });
  if (order.state !== 'paid') return res.status(400).json({ error: 'Order must be paid before delivery' });

  const listing = findListing(db, order.listingId);
  order.state = 'delivered';
  order.deliveredAt = new Date().toISOString();
  order.account = listing.account; // reveal credentials to buyer
  listing.sold = true;
  listing.reserved = false;

  saveDB(db);
  res.json(order);
});

// Get order details (buyer or seller)
app.get('/api/order/:id', requireAuth, (req, res) => {
  const db = loadDB();
  const order = findOrder(db, req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.buyer !== req.user.email && order.seller !== req.user.email) return res.status(403).json({ error: 'Not authorized to view this order' });

  // include account only if delivered and requester is buyer or seller
  const safe = { ...order };
  if (order.state !== 'delivered') delete safe.account;
  res.json(safe);
});

// List orders for current user
app.get('/api/orders', requireAuth, (req, res) => {
  const db = loadDB();
  const list = (db.orders || []).filter(o => o.buyer === req.user.email || o.seller === req.user.email);
  res.json(list);
});

app.post('/api/payment', requireAuth, (req, res) => {
  const { amount, method } = req.body;
  const parsed = Number(amount);
  if (!parsed || parsed <= 0) return res.status(400).json({ error: 'Invalid amount' });

  const feeRates = { credit: 0.03, paypal: 0.04, balance: 0.0 };
  const feeRate = feeRates[method] ?? 0.03;
  const fee = Math.round(parsed * feeRate * 100) / 100;
  const total = Math.round((parsed + fee) * 100) / 100;

  // For demo, record payment to listings (or payments log)
  const db = loadDB();
  db.listings.push({
    id: Date.now(),
    type: 'payment',
    user: req.user.email,
    method,
    amount: parsed,
    fee,
    total,
    createdAt: new Date().toISOString()
  });
  saveDB(db);

  res.json({ message: 'Payment processed', amount: parsed, fee, total });
});

app.post('/api/calculate', (req, res) => {
  const { service, price, months } = req.body;
  if (service === 'account') {
    const sellerFee = (price || 0) * 0.06;
    const buyerFee = (price || 0) * 0.06;
    const sellerReceives = (price || 0) - sellerFee;
    const buyerPays = (price || 0) + buyerFee;
    const platformRevenue = sellerFee + buyerFee;
    return res.json({ sellerFee, buyerFee, sellerReceives, buyerPays, platformRevenue });
  }
  if (service === 'game') {
    const monthly = 5;
    const total = (months || 0) * monthly;
    return res.json({ monthlyFee: monthly, months: months || 0, total });
  }
  res.status(400).json({ error: 'Unknown service' });
});

app.get('/api/me', requireAuth, (req, res) => {
  const { username, email, role, createdAt } = req.user;
  res.json({ username, email, role, createdAt });
});

// Simple logging endpoint for metrics / debugging
app.post('/api/log', (req, res) => {
  try {
    const db = loadDB();
    const entry = { id: Date.now(), ts: new Date().toISOString(), message: req.body.message || '', meta: req.body.meta || {} };
    db.logs = db.logs || [];
    db.logs.push(entry);
    saveDB(db);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`4Tplayers backend running on http://localhost:${PORT}`));
