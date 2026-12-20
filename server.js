const express = require('express');
const path = require('path');
const app = express();
app.use(express.json());

const API_KEY = process.env.GEMINI_API_KEY || '';

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/ask', async (req, res) => {
  const prompt = (req.body.prompt || '').trim();
  if (!prompt) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  try {
    const url = `https://googleapis.com{API_KEY}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Bạn là Nova AI - trợ lý AI thông minh, thân thiện, trả lời ngắn gọn, dễ hiểu bằng tiếng Việt.' }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }]
      })
    });
    const data = await r.json();
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || ('Lỗi: ' + JSON.stringify(data.error || 'Chưa cấu hình GEMINI_API_KEY'));
    res.json({ reply });
  } catch (err) {
    res.json({ reply: 'Không thể kết nối máy chủ AI lúc này.' });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI DANG CHAY TAI http://localhost:4000'));
