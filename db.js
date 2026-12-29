const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, 'data', 'db.json');
const empty = () => ({
  students: {}, staff: {}, assignments: [], submissions: [], scores: {},
  attendance: {}, discipline: [], counseling: [], notifications: {},
  positions: [], applications: [],
});

fs.mkdirSync(path.dirname(FILE), { recursive: true });
const db = fs.existsSync(FILE)
  ? { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }
  : empty();

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, FILE);
}
const uid = () => crypto.randomBytes(6).toString('hex');

module.exports = { db, save, uid };