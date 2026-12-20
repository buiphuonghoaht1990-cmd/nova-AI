const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json());

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/ask', (req, res) => {
  const prompt = (req.body.prompt || '').trim();
  if (!prompt) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài đặt biến GEMINI_API_KEY trên Render!' });

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: 'Bạn là Nova AI - trợ lý AI thông minh được sáng tạo và phát triển bởi TEN_CUA_BAN. Khi ai hỏi ai tạo ra bạn, hãy tự hào trả lời người tạo ra bạn là TEN_CUA_BAN. Trả lời thân thiện, ngắn gọn bằng tiếng Việt.' }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }]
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


