const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '5mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/ask', (req, res) => {
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (history.length === 0) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài đặt biến GEMINI_API_KEY trên Render!' });

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [{
        text: 'Bạn là Nova AI - trợ lý AI thông minh, thân thiện, trả lời bằng tiếng Việt. Bạn ghi nhớ toàn bộ nội dung cuộc trò chuyện để làm theo yêu cầu tiếp nối của người dùng. CHỈ KHI NÀO người dùng trực tiếp hỏi "ai tạo ra bạn" hoặc hỏi về nguồn gốc của bạn thì mới trả lời người tạo ra bạn là TEN_CUA_BAN; tuyệt đối không tự ý nhắc đến điều này trong các câu trả lời bình thường.'
      }]
    },
    contents: history.slice(-20)
  });

  const host = ['generativelanguage', 'googleapis', 'com'].join('.');
  const apiPath = '/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' + encodeURIComponent(API_KEY);

  const options = {
    hostname: host,
    path: apiPath,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
  };

  const apiReq = https.request(options, (apiRes) => {
    let raw = '';
    apiRes.on('data', chunk => raw += chunk);
    apiRes.on('end', () => {
      try {
        const data = JSON.parse(raw);
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || ('Lỗi Google API: ' + (data?.error?.message || raw));
        res.json({ reply });
      } catch (e) { res.json({ reply: 'Lỗi đọc dữ liệu từ AI.' }); }
    });
  });

  apiReq.on('error', (err) => res.json({ reply: 'Lỗi mạng: ' + err.message }));
  apiReq.write(payload);
  apiReq.end();
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI SAN SANG TAI http://localhost:4000'));
