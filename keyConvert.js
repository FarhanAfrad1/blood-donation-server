const fs = require('fs');
const key = fs.readFileSync('./blood-donation-firebase-token.json', 'utf-8');
const base64 = Buffer.from(key).toString('base64');
console.log(base64)