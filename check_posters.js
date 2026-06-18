require('dotenv').config();
const mongoose = require('mongoose');
mongoose.connect(process.env.MONGO_URI).then(async () => {
  const Post = require('./src/models/Post');
  const posts = await Post.find({ poster: { $exists: true, $ne: '' } }).limit(5).lean();
  posts.forEach(p => console.log(p.title, '|', p.poster));
  process.exit(0);
}).catch(err => { console.error(err); process.exit(1); });
