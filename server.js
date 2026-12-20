const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const ADMIN_PASS = 'ADMIN2014';

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên',
  creatorAge: '',
  creatorClass: '',
  creatorAge: '',
  creatorClass: '',
  prompt: 'Bạn là trợ lý AI thông minh, trả lời bằng tiếng Việt. QUY TẮC BẮT BUỘC: Đi thẳng trực tiếp vào câu trả lời cần thiết, ngắn gọn, rõ ràng, có gạch đầu dòng in đậm từ khóa và chèn các biểu tượng (✨, 🚀, 💡, 📌, ✅...) ở đầu ý chính. TUYỆT ĐỐI KHÔNG tự giới thiệu tên, không chào hỏi rườm rà và KHÔNG BAO GIỜ nhắc đến tên người tạo ra bạn, trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn".',
  totalAsks: 0,
  recentLogs: []
};

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/admin/get', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu Admin!' });
  res.json({ ok: true, config: aiConfig });
});

app.post('/admin/save', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu Admin!' });
    if (req.body.creator) aiConfig.creator = String(req.body.creator).slice(0, 40);
  if (req.body.creatorAge !== undefined) aiConfig.creatorAge = String(req.body.creatorAge).slice(0, 20);
  if (req.body.creatorClass !== undefined) aiConfig.creatorClass = String(req.body.creatorClass).slice(0, 60);
  if (req.body.prompt) aiConfig.prompt = String(req.body.prompt).slice(0, 2000);
  res.json({ ok: true, config: aiConfig });
});

app.post('/ask', (req, res) => {
  const t0 = Date.now();
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  const temp = typeof req.body.temp === 'number' ? req.body.temp : 0.7;
  const maxTokens = typeof req.body.maxTokens === 'number' ? req.body.maxTokens : 2048;

  if (history.length === 0) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài đặt biến GEMINI_API_KEY trên Render!' });

  aiConfig.totalAsks++;
  const lastUserParts = history[history.length - 1]?.parts || [];
  const lastText = lastUserParts.map(p => p.text || '[Hình ảnh]').join(' ').slice(0, 80);

    const extraInfo = [
    aiConfig.creatorAge ? `Tuổi: ${aiConfig.creatorAge}` : '',
    aiConfig.creatorClass ? `Lớp/Trường: ${aiConfig.creatorClass}` : ''
  ].filter(Boolean).join(', ');
  const sysText = aiConfig.prompt.replace(/TEN_CUA_BAN/g, aiConfig.creator) + ` (Người sáng tạo ra bạn là ${aiConfig.creator}${extraInfo ? ' - ' + extraInfo : ''}).`;

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: sysText }] },
    contents: history.slice(-20),
    generationConfig: { temperature: temp, maxOutputTokens: maxTokens }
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
      const latency = Date.now() - t0;
      try {
        const data = JSON.parse(raw);
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || ('Lỗi Google API: ' + (data?.error?.message || raw));
        aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText, ms: latency });
        if (aiConfig.recentLogs.length > 15) aiConfig.recentLogs.pop();
        res.json({
          reply,
          debug: { latency, model: 'gemini-3.5-flash-lite', temp, maxTokens, chars: reply.length }
        });
      } catch (e) { res.json({ reply: 'Lỗi đọc dữ liệu từ AI.' }); }
    });
  });

  apiReq.on('error', (err) => res.json({ reply: 'Lỗi mạng: ' + err.message }));
  apiReq.write(payload);
  apiReq.end();
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI ADMIN & PLAYGROUND SAN SANG TAI http://localhost:4000'));


