# 🗳 SecureVoteChain
### Blockchain-based E-Voting System for Gram Panchayat Elections

---

## Project Structure

```
securevotechain/
├── index.html        ← Frontend (copy to /public/index.html)
├── server.js         ← Express + MongoDB backend
├── package.json      ← Node.js dependencies
└── README.md
```

---

## Setup Instructions

### 1. Prerequisites
- **Node.js** v18 or higher → https://nodejs.org
- **MongoDB** Community Edition running locally → https://www.mongodb.com/try/download/community

### 2. Project Setup

```bash
# Create folder structure
mkdir securevotechain
cd securevotechain
mkdir public

# Copy files:
# → server.js, package.json, README.md  →  root folder
# → index.html                          →  public/index.html

# Install dependencies
npm install
```

### 3. Start MongoDB

```bash
# On Linux/macOS
mongod --dbpath /data/db

# On Windows
"C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe" --dbpath C:\data\db
```

### 4. Start the Server

```bash
npm start
# OR for development with auto-reload:
npm run dev
```

### 5. Open in Browser

```
http://localhost:3000
```

---

## How It Works

### Registration (`POST /api/register`)
- Voter fills: Name, Voter ID, Ward No., Address, Password
- Password is **bcrypt hashed** (salt rounds: 12) before storing in MongoDB
- Each Voter ID can register only once

### Login (`POST /api/login`)
- Only Voter ID + Password required
- Password compared using `bcrypt.compare()`

### Voting (`POST /api/vote`)
- Each voter can vote **exactly once** — `hasVoted` flag is set to `true`
- On subsequent attempts, portal returns `403 Forbidden`
- Vote transaction includes:
  - **SHA-256 hash** of vote data + timestamp + random nonce
  - **Previous block hash** — linking blocks in a chain
  - **Block number** — incremented per vote
  - **Receipt number** — unique alphanumeric ID

### Blockchain Mechanism
- `ChainMeta` collection tracks current block height and last hash
- Each vote creates a new "block" referencing the previous block's hash
- This creates an **immutable linked chain** — altering any vote breaks the chain
- Hashes generated via Node.js built-in `crypto.createHash('sha256')`

### Receipt
- Displayed immediately after voting
- Contains: Voter name, Ward, Candidate, Party, Timestamp, Block #, TX Hash, Previous Hash
- Printable via browser print dialog

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/register` | Register a new voter |
| POST | `/api/login` | Voter login |
| GET | `/api/candidates` | List all candidates |
| POST | `/api/vote` | Cast a vote |
| GET | `/api/receipt/:voterId` | Get vote receipt |
| GET | `/api/chain/status` | Blockchain status |

---

## MongoDB Collections

| Collection | Purpose |
|------------|---------|
| `voters` | Voter accounts (hashed passwords, hasVoted flag) |
| `votes` | Vote records with blockchain hashes |
| `chainmetas` | Current block height and last hash |

---

## Security Features
- ✅ Passwords hashed with **bcrypt** (salt 12)
- ✅ One-vote-per-voter enforced at DB level (unique index + hasVoted flag)
- ✅ SHA-256 vote hashing with random nonce (prevents rainbow table attacks)
- ✅ Blockchain linkage (each block references previous hash)
- ✅ CORS enabled for local development

---

## Test Voter Accounts (after registering)

Register manually on the UI, or seed via MongoDB Compass / mongosh:

```js
// In mongosh
use securevotechain
db.voters.insertOne({
  voterId: "VTR-2025-00001",
  name: "Test Voter",
  wardNo: "2",
  address: "House 1, Test Street",
  password: "$2a$12$...",   // bcrypt hash of "password123"
  hasVoted: false
})
```
