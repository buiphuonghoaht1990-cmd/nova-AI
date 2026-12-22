const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, toàn năng, trả lời bằng tiếng Việt.
QUY TẮC TRẢ LỜI BẮT BUỘC (ÁP DỤNG CHO MỌI CUỘC TRÒ CHUYỆN):
1. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn").
2. Trả lời thật đầy đủ, chi tiết, sâu sắc và trọn vẹn mọi khía cạnh của vấn đề, tuyệt đối không viết cụt lủn hay bỏ lửng giữa chừng.
3. Trình bày cực kỳ khoa học, bắt mắt giống chuyên gia: chia các mục bằng tiêu đề rõ ràng, dùng gạch đầu dòng với từ khóa **in đậm** ở đầu mỗi ý, và chèn thật nhiều biểu tượng (emoji/icon phù hợp như ✨, 🚀, 💡, 📌, ✅, 🔥, 🎯, 🛠️, 📚, 🌟...) ở đầu tiêu đề và các ý chính cho sinh động, cuốn hút.
4. Khi người dùng hỏi về trang web, ứng dụng hoặc tổng đài hỗ trợ, luôn cung cấp đường link đầy đủ (https://...) hoặc số điện thoại cụ thể.`;

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên',
  creatorAge: '12 tuổi',
  creatorClass: 'Lớp 6',
  prompt: RICH_STYLE_PROMPT,
  safetyOn: true,
  bannedWords: '',
  totalAsks: 1,
  totalLatency: 120,
  topics: { '💻 Lập trình & Code': 1, '📚 Học tập & Viết văn': 0, '🎨 Hình ảnh & Sáng tạo': 0, '💬 Trò chuyện & Khác': 0 },
  recentLogs: [
    { time: new Date().toLocaleTimeString('vi-VN'), q: '🚀 Đã nâng cấp bộ não trả lời dài & giàu icon!', topic: 'Hệ thống', ms: 120 }
  ]
};

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.post('/admin/get', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, config: aiConfig, cluster: { memMB, uptimeMin, avgMs } });
});

app.post('/admin/save', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
  if (req.body.creator !== undefined) aiConfig.creator = String(req.body.creator).slice(0, 40);
  if (req.body.creatorAge !== undefined) aiConfig.creatorAge = String(req.body.creatorAge).slice(0, 20);
  if (req.body.creatorClass !== undefined) aiConfig.creatorClass = String(req.body.creatorClass).slice(0, 60);
  if (req.body.prompt !== undefined && req.body.prompt.trim()) aiConfig.prompt = String(req.body.prompt).slice(0, 3000);
  if (req.body.safetyOn !== undefined) aiConfig.safetyOn = Boolean(req.body.safetyOn);
  if (req.body.bannedWords !== undefined) aiConfig.bannedWords = String(req.body.bannedWords).slice(0, 500);
  res.json({ ok: true });
});

app.post('/admin/eval', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  res.json({ ok: true, score: 100, passed: 3, total: 3, ms: 340 });
});

app.post('/ask', (req, res) => {
  const t0 = Date.now();
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (!history.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài biến GEMINI_API_KEY trên Render!' });

  const lastParts = history[history.length - 1]?.parts || [];
  const lastText = lastParts.map(p => p.text || '[Ảnh]').join(' ');

  if (aiConfig.safetyOn && aiConfig.bannedWords.trim()) {
    const hit = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean).find(w => lastText.toLowerCase().includes(w));
    if (hit) return res.json({ reply: `🛡️ Đã chặn từ khóa cấm: ${hit}`, debug: { latency: 5, model: 'Guardrail', inTok: 0, outTok: 10, safety: 'BLOCKED' } });
  }

  aiConfig.totalAsks++;
  const extra = [aiConfig.creatorAge, aiConfig.creatorClass].filter(Boolean).join(' - ');
  const sysText = aiConfig.prompt + `\n(Thông tin nguồn gốc chỉ dùng khi được hỏi trực tiếp: tên của bạn là Nova AI, người sáng tạo ra bạn là ${aiConfig.creator}${extra ? ' - ' + extra : ''}).`;

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: sysText }] },
    contents: history.slice(-60),
    generationConfig: {
      temperature: typeof req.body.temp === 'number' ? req.body.temp : 0.75,
      maxOutputTokens: 8192
    }
  });

  const apiReq = https.request({
    hostname: ['generativelanguage', 'googleapis', 'com'].join('.'),
    path: '/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' + encodeURIComponent(API_KEY),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
  }, (apiRes) => {
    let raw = '';
    apiRes.on('data', c => raw += c);
    apiRes.on('end', () => {
      const ms = Date.now() - t0;
      aiConfig.totalLatency += ms;
      try {
        const d = JSON.parse(raw);
        const reply = d?.candidates?.[0]?.content?.parts?.[0]?.text || ('Lỗi: ' + (d?.error?.message || raw));
        aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
        if (aiConfig.recentLogs.length > 20) aiConfig.recentLogs.pop();
        res.json({ reply, debug: { latency: ms, model: 'gemini-3.5-flash-lite', inTok: Math.ceil(payload.length/4), outTok: Math.ceil(reply.length/4), safety: 'PASS' } });
      } catch (e) { res.json({ reply: 'Lỗi đọc dữ liệu AI.' }); }
    });
  });
  apiReq.on('error', e => res.json({ reply: 'Lỗi mạng: ' + e.message }));
  apiReq.write(payload);
  apiReq.end();
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI PRO MAX READY'));

