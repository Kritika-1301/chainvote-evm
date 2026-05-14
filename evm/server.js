/**
 * SecureVoteChain — Backend Server
 * Stack: Node.js · Express · MongoDB (Mongoose) · bcrypt · crypto
 *
 * ── PRIVACY DESIGN ──
 * Voter IDs are NEVER stored in plaintext.
 * Every voterId is hashed with SHA-256 (voterIdHash) before persisting.
 * The original voterId is only held in memory during a single request.
 *
 * Run: npm install  →  npm start
 */

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/securevotechain';

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'secureadmintoken';

/* ── MIDDLEWARE ── */
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ── MONGODB CONNECTION ── */
mongoose.connect(MONGO_URI)
  .then(async () => {

    console.log('✅ MongoDB connected →', MONGO_URI);

    await initChain();

    app.listen(PORT, () => {
      console.log(`
╔══════════════════════════════════════════╗
║  🗳  SecureVoteChain Server Running      ║
║  http://localhost:${PORT}                ║
╚══════════════════════════════════════════╝
      `);
    });

  })
  .catch(err => {
    console.error('❌ MongoDB error:', err.message);
    process.exit(1);
  });

/* ════════════════════════════════════════════
   SCHEMAS & MODELS
══════════════════════════════════════════════ */

/**
 * Voter Schema
 * voterIdHash = SHA-256(voterId.toUpperCase()) — raw voterId is NEVER stored.
 */
const voterSchema = new mongoose.Schema({
  voterIdHash: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  wardNo: { type: String, required: true },
  address: { type: String, required: true },
  dob: { type: String, required: false },          // YYYY-MM-DD (stored for age verification)
  password: { type: String, required: true },
  hasVoted: { type: Boolean, default: false },
  voteReceiptNumber: { type: String, unique: true, sparse: true },
  registeredAt: { type: Date, default: Date.now },
  faceDescriptor: { type: [Number], default: [] }  // 128-element face embedding
});

const voteSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  blockNumber: { type: Number, required: true },
  ballotHash: { type: String, required: true },
  txHash: { type: String, required: true, unique: true },
  prevHash: { type: String, required: true },
  receiptNumber: { type: String, required: true, unique: true }
});

const chainMetaSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  blockHeight: { type: Number, default: 8472 },
  lastHash: { type: String, default: '0'.repeat(64) }
});

const Voter = mongoose.model('Voter', voterSchema);
const Vote = mongoose.model('Vote', voteSchema);
const ChainMeta = mongoose.model('ChainMeta', chainMetaSchema);

async function initChain() {
  const exists = await ChainMeta.findOne({ key: 'main' });
  if (!exists) {
    await ChainMeta.create({ key: 'main', blockHeight: 8472, lastHash: '0'.repeat(64) });
    console.log('⛓   Genesis block initialized');
  }

  /* ── Drop legacy stale indexes left from old plaintext schema ── */
  const staleIndexes = [
    { collection: 'voters', index: 'voterId_1' },
    { collection: 'votes', index: 'voterId_1' }
  ];
  for (const { collection, index } of staleIndexes) {
    try {
      const col = mongoose.connection.db.collection(collection);
      const indexes = await col.indexes();
      if (indexes.find(i => i.name === index)) {
        await col.dropIndex(index);
        console.log(`🧹  Dropped stale index: ${index} from ${collection}`);
      }
    } catch (e) {
      // Non-fatal — index may already be gone
    }
  }
}

/* ════════════════════════════════════════════
   UTILITY FUNCTIONS
══════════════════════════════════════════════ */

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Euclidean distance between two face descriptor arrays.
 * face-api.js descriptors are 128-dimensional Float32 vectors.
 * Distance < 0.55 is considered a match.
 */
function euclidean(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  return Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0));
}

function hashVoterId(rawId) {
  return sha256(rawId.trim().toUpperCase());
}

function genReceiptNum() {
  return 'RCP-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).substr(2, 4).toUpperCase();
}

function maskVoterId(rawId) {
  const id = rawId.trim().toUpperCase();
  if (id.length <= 4) return id[0] + '***';
  return id.slice(0, 3) + '***' + id.slice(-3);
}

/* ════════════════════════════════════════════
   CANDIDATES
══════════════════════════════════════════════ */

const CANDIDATES = [
  { id: 1, name: 'Ramesh Kumar Verma', party: 'Indian National Congress', symbol: '✋', wardNo: '2' },
  { id: 2, name: 'Sunita Devi Sharma', party: 'Bharatiya Janata Party', symbol: '🌸', wardNo: '2' },
  { id: 3, name: 'Gurpreet Singh Sandhu', party: 'Aam Aadmi Party', symbol: '🧹', wardNo: '2' },
  { id: 4, name: 'Harpreet Kaur Gill', party: 'Shiromani Akali Dal', symbol: '⚖️', wardNo: '2' },
  { id: 5, name: 'Mohan Lal Yadav', party: 'Independent', symbol: '🌾', wardNo: '2' },
  { id: 6, name: 'Anita Kumari Dhaliwal', party: 'Bahujan Samaj Party', symbol: '🐘', wardNo: '2' }
];

/* ════════════════════════════════════════════
   AUTH ROUTES
══════════════════════════════════════════════ */

app.post('/api/register', async (req, res) => {
  try {
    const { name, voterId, wardNo, address, dob, password } = req.body;

    if (!name || !voterId || !wardNo || !address || !password) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    if (voterId.trim().length < 6) {
      return res.status(400).json({ success: false, message: 'Voter ID must be at least 6 characters.' });
    }

    // ── Age validation: must be 18+ ──
    if (dob) {
      const birth = new Date(dob);
      const today = new Date();
      let age = today.getFullYear() - birth.getFullYear();
      const m = today.getMonth() - birth.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
      if (isNaN(age) || age < 18) {
        return res.status(400).json({ success: false, message: `You must be at least 18 years old to register. Provided age: ${isNaN(age) ? 'invalid date' : age}.` });
      }
    }

    const voterIdHash = hashVoterId(voterId);

    const existing = await Voter.findOne({ voterIdHash });
    if (existing) {
      return res.status(409).json({ success: false, message: 'Voter ID already registered.' });
    }

    const salt = await bcrypt.genSalt(12);
    const hashed = await bcrypt.hash(password, salt);

    await Voter.create({
      voterIdHash,
      name: name.trim(),
      wardNo,
      address: address.trim(),
      dob: dob || null,
      password: hashed
    });

    res.status(201).json({
      success: true,
      message: 'Voter registered successfully.',
      voter: {
        voterId: maskVoterId(voterId),
        name: name.trim(),
        wardNo,
        address: address.trim(),
        hasVoted: false
      }
    });

  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, message: 'Server error. Please try again.' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { voterId, password } = req.body;
    if (!voterId || !password) {
      return res.status(400).json({ success: false, message: 'Voter ID and password are required.' });
    }

    if (voterId.toLowerCase() === 'admin') {
      if (password === ADMIN_PASSWORD) {
        return res.json({ success: true, isAdmin: true, token: ADMIN_TOKEN });
      }
      return res.status(401).json({ success: false, message: 'Incorrect admin password.' });
    }

    const voterIdHash = hashVoterId(voterId);
    const voter = await Voter.findOne({ voterIdHash });
    if (!voter) {
      return res.status(401).json({ success: false, message: 'Voter ID not found.' });
    }

    const match = await bcrypt.compare(password, voter.password);
    if (!match) {
      return res.status(401).json({ success: false, message: 'Incorrect password.' });
    }

    res.json({
      success: true,
      voter: {
        voterId: maskVoterId(voterId),
        name: voter.name,
        wardNo: voter.wardNo,
        address: voter.address,
        hasVoted: voter.hasVoted,
        hasFace: !!(voter.faceDescriptor && voter.faceDescriptor.length > 0)
      }
    });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

/* ════════════════════════════════════════════
   VOTING ROUTES
══════════════════════════════════════════════ */

app.get('/api/candidates', (req, res) => {
  res.json({ success: true, candidates: CANDIDATES });
});

app.post('/api/vote', async (req, res) => {
  try {

    const { voterId, candidateId } = req.body;

    if (!voterId || !candidateId) {
      return res.status(400).json({
        success: false,
        message: 'voterId and candidateId are required.'
      });
    }

    const voterIdHash = hashVoterId(voterId);

    const voter = await Voter.findOne({ voterIdHash });

    if (!voter) {
      return res.status(404).json({
        success: false,
        message: 'Voter not found.'
      });
    }

    /* ONE VOTE ONLY */
    if (voter.hasVoted) {

      let receiptData = null;

      if (voter.voteReceiptNumber) {

        const existingVote = await Vote.findOne({
          receiptNumber: voter.voteReceiptNumber
        }).lean();

        if (existingVote) {
          receiptData = {
            receiptNumber: existingVote.receiptNumber,
            voterName: voter.name,
            voterId: maskVoterId(voterId),
            ward: voter.wardNo,
            ballotPrivacy: 'CONFIDENTIAL',
            ballotHash: existingVote.ballotHash,
            timestamp: existingVote.timestamp,
            blockNumber: existingVote.blockNumber,
            txHash: existingVote.txHash,
            prevHash: existingVote.prevHash
          };
        }
      }

      return res.status(403).json({
        success: false,
        message: 'You have already voted. Portal is closed for this voter.',
        receipt: receiptData
      });
    }

    const candidate = CANDIDATES.find(
      c => c.id === parseInt(candidateId)
    );

    if (!candidate) {
      return res.status(400).json({
        success: false,
        message: 'Invalid candidate.'
      });
    }

    let chain = await ChainMeta.findOne({ key: 'main' });

    if (!chain) {
      chain = await ChainMeta.create({
        key: 'main',
        blockHeight: 8472,
        lastHash: '0'.repeat(64)
      });
    }

    const blockNumber = chain.blockHeight + 1;
    const prevHash = chain.lastHash;

    const timestamp = new Date().toISOString();

    const nonce = crypto.randomBytes(16).toString('hex');

    const rawData = JSON.stringify({
      candidateId,
      timestamp,
      blockNumber,
      prevHash,
      nonce
    });

    const txHash = sha256(rawData);

    const ballotHash = sha256(
      JSON.stringify({ candidateId, nonce })
    );

    const receiptNumber = genReceiptNum();

    const vote = await Vote.create({
      timestamp: new Date(timestamp),
      blockNumber,
      ballotHash,
      txHash,
      prevHash,
      receiptNumber
    });

    await Voter.updateOne(
      { voterIdHash },
      {
        hasVoted: true,
        voteReceiptNumber: receiptNumber
      }
    );

    await ChainMeta.updateOne(
      { key: 'main' },
      {
        blockHeight: blockNumber,
        lastHash: txHash
      }
    );

    return res.status(201).json({
      success: true,
      message: 'Vote successfully recorded on blockchain.',
      receipt: {
        receiptNumber: vote.receiptNumber,
        voterName: voter.name,
        voterId: maskVoterId(voterId),
        ward: voter.wardNo,
        ballotPrivacy: 'CONFIDENTIAL',
        ballotHash: vote.ballotHash,
        timestamp: vote.timestamp,
        blockNumber: vote.blockNumber,
        txHash: vote.txHash,
        prevHash: vote.prevHash
      }
    });

  } catch (err) {

    console.error('Vote error:', err);

    return res.status(500).json({
      success: false,
      message: 'Server error while recording vote.'
    });

  }
});

/* ════════════════════════════════════════════
   FACE RECOGNITION ROUTES
══════════════════════════════════════════════ */

/**
 * POST /api/register-face
 * Body: { voterId, faceDescriptor: number[128] }
 * Saves face embedding to the voter document.
 */
app.post('/api/register-face', async (req, res) => {
  try {
    const { voterId, faceDescriptor } = req.body;
    if (!voterId || !Array.isArray(faceDescriptor) || faceDescriptor.length < 10) {
      return res.status(400).json({ success: false, message: 'Invalid face data.' });
    }
    const voterIdHash = hashVoterId(voterId);
    const voter = await Voter.findOne({ voterIdHash });
    if (!voter) return res.status(404).json({ success: false, message: 'Voter not found.' });
    await Voter.updateOne({ voterIdHash }, { faceDescriptor });
    res.json({ success: true, message: 'Face registered successfully.' });
  } catch (err) {
    console.error('Register-face error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

/**
 * POST /api/verify-face
 * Body: { voterId, faceDescriptor: number[128] }
 * Returns { success: true } if the live face matches the stored descriptor.
 * If no face was ever registered, returns { success: true, noFace: true } — graceful fallback.
 */
app.post('/api/verify-face', async (req, res) => {
  try {
    const { voterId, faceDescriptor } = req.body;
    if (!voterId || !Array.isArray(faceDescriptor)) {
      return res.status(400).json({ success: false, message: 'Missing data.' });
    }
    const voterIdHash = hashVoterId(voterId);
    const voter = await Voter.findOne({ voterIdHash });
    if (!voter) return res.status(404).json({ success: false, message: 'Voter not found.' });

    // Graceful fallback: no face stored → skip verification
    if (!voter.faceDescriptor || voter.faceDescriptor.length === 0) {
      return res.json({ success: true, noFace: true, message: 'No face registered — access granted.' });
    }

    const dist = euclidean(voter.faceDescriptor, faceDescriptor);
    const match = dist < 0.55;  // standard face-api.js threshold
    console.log(`Face verify distance: ${dist.toFixed(4)} → ${match ? 'MATCH' : 'REJECT'}`);

    res.json({
      success: match,
      distance: parseFloat(dist.toFixed(4)),
      message: match ? 'Face verified.' : 'Face not recognised. Please try again.'
    });
  } catch (err) {
    console.error('Verify-face error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

app.get('/api/receipt/:voterId', async (req, res) => {
  try {
    const rawId = req.params.voterId;
    const voterIdHash = hashVoterId(rawId);

    const voter = await Voter.findOne({ voterIdHash }).lean();
    if (!voter || !voter.voteReceiptNumber) {
      return res.status(404).json({ success: false, message: 'No vote record found for this voter.' });
    }

    const vote = await Vote.findOne({ receiptNumber: voter.voteReceiptNumber }).select('-__v').lean();
    if (!vote) {
      return res.status(404).json({ success: false, message: 'No vote record found for this voter.' });
    }

    res.json({
      success: true,
      receipt: {
        receiptNumber: vote.receiptNumber,
        voterName: voter.name,
        voterId: maskVoterId(rawId),
        ward: voter.wardNo,
        ballotPrivacy: 'CONFIDENTIAL',
        ballotHash: vote.ballotHash,
        timestamp: vote.timestamp,
        blockNumber: vote.blockNumber,
        txHash: vote.txHash,
        prevHash: vote.prevHash
      }
    });
  } catch (err) {
    console.error('Receipt error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

app.get('/api/chain/status', async (req, res) => {
  try {
    const chain = await ChainMeta.findOne({ key: 'main' });
    const totalVotes = await Vote.countDocuments();
    res.json({
      success: true,
      blockHeight: chain ? chain.blockHeight : 8472,
      lastHash: chain ? chain.lastHash : '0'.repeat(64),
      totalVotes,
      protocol: 'SHA-256',
      status: 'ACTIVE'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

/* ════════════════════════════════════════════
   ADMIN ROUTES (read-only)
══════════════════════════════════════════════ */

function requireAdmin(req, res, next) {
  const auth = req.headers['authorization'];
  if (auth && auth === `Bearer ${ADMIN_TOKEN}`) return next();
  return res.status(401).json({ success: false, message: 'Unauthorized: Admin access required.' });
}

app.get('/api/admin/voters', requireAdmin, async (req, res) => {
  try {
    const voters = await Voter.find({})
      .select('name wardNo address hasVoted registeredAt')  // voterIdHash intentionally excluded
      .lean();

    res.json({
      success: true,
      voters: voters.map(v => ({
        name: v.name,
        ward: v.wardNo,
        address: v.address,
        hasVoted: v.hasVoted,
        registeredAt: v.registeredAt
      }))
    });
  } catch (err) {
    console.error('Admin voters error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

app.get('/api/admin/votes', requireAdmin, async (req, res) => {
  try {
    const votes = await Vote.find({})
      .select('timestamp blockNumber ballotHash txHash prevHash receiptNumber')
      .sort({ timestamp: -1 })
      .lean();

    res.json({
      success: true,
      votes: votes.map(v => ({
        timestamp: v.timestamp,
        blockNumber: v.blockNumber,
        ballotHash: v.ballotHash,
        txHash: v.txHash,
        prevHash: v.prevHash,
        receiptNum: v.receiptNumber
      }))
    });
  } catch (err) {
    console.error('Admin votes error:', err);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

/* ── Fallback: serve frontend ── */
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ── START ── 
app.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════╗
║  🗳  SecureVoteChain Server Running      ║
║  http://localhost:${PORT}                    ║
║  MongoDB: ${MONGO_URI.substring(0, 30)}...  ║
║  🔒  Voter IDs: SHA-256 hashed only      ║
╚══════════════════════════════════════════╝
  `);
});*/
