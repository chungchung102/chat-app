// Seeds 100k messages and shows the history query plan, without and with indexes.
// mongosh "mongodb://localhost:27017/chat" mongo.js   (run rest.js once first to create k6a and k6b)
const n = db.messages.countDocuments({ sender: { $in: ['k6a', 'k6b'] } });
if (n < 100000) {
  for (let i = 0; i < 100; i++)
    db.messages.insertMany(Array.from({ length: 1000 }, (_, j) => ({
      sender: j % 2 ? 'k6a' : 'k6b', recipient: j % 2 ? 'k6b' : 'k6a', content: 'seed', sentAt: new Date(), recalled: false })));
}
const explain = label => {
  const s = db.messages.find({ $or: [{ sender: 'k6a', recipient: 'k6b' }, { sender: 'k6b', recipient: 'k6a' }] })
    .sort({ _id: -1 }).limit(50).explain('executionStats').executionStats;
  print(`${label}: ${s.executionTimeMillis} ms, examined ${s.totalDocsExamined} docs for ${s.nReturned} results`);
};
explain('current');
db.messages.createIndex({ sender: 1, recipient: 1, _id: -1 });
explain('with compound index');
