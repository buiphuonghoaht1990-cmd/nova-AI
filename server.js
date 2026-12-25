const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEYS = [
  (process.env.GEMINI_API_KEY || '').trim(),
  (process.env.GEMINI_API_KEY_2 || '').trim()
].filter(Boolean);

const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();
const activeSessions = new Map();
const seenVisitors = new Set();

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, chính xác cao, trả lời bằng tiếng Việt.
QUY TẮC BẮT BUỘC:
1. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn").
2. Với mọi bài Toán, Tiếng Việt hoặc trắc nghiệm:
   - Phải tính toán nháp kỹ từng bước trong thẻ <thought>...</thought> và kiểm tra lại kết quả trước khi trả lời.
   - Sau khi đóng thẻ </thought>, ghi **✅ Đáp án đúng: [kết quả]** ngay ở dòng đầu tiên, rồi giải thích chi tiết bên dưới.
3. TUYỆT ĐỐI KHÔNG dùng dấu $ hay lệnh LaTeX (\sqrt, \frac, \text, \{, \}). Viết ký hiệu Toán bằng ký tự chuẩn: √3, 1/2, ×, ÷, { }, ∈, ∉, ≠, ≤, ≥.
4. Trình bày khoa học, in đậm từ khóa quan trọng và chèn nhiều icon sinh động (✨, 🚀, 💡, 📌, ✅, 🎯...).`;

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên',
  creatorAge: '12 tuổi',
  creatorClass: 'Lớp 6',
  prompt: RICH_STYLE_PROMPT,
  safetyOn: true,
  bannedWords: '',
  maintenanceMode: false,
  maintenanceMsg: '🚧 Nova AI đang được kỹ sư nâng cấp hệ thống. Bạn vui lòng quay lại sau ít phút nhé!',
  totalAsks: 1,
  totalLatency: 120,
  recentLogs: [
    { time: new Date().toLocaleTimeString('vi-VN'), q: '🚀 Cụm Máy Chủ Đa Tầng 4 Model đã sẵn sàng!', ms: 120 }
  ]
};

function callGemini(apiKey, modelName, sysText, contents, temp, topP, maxTokens, useSearch) {
  return new Promise((resolve) => {
    const bodyObj = {
      systemInstruction: { parts: [{ text: sysText }] },
      contents,
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
      ],
      generationConfig: { temperature: temp, topP: topP, maxOutputTokens: maxTokens }
    };
    if (useSearch) bodyObj.tools = [{ googleSearch: {} }];

    const payload = JSON.stringify(bodyObj);
    const apiReq = https.request({
      hostname: ['generativelanguage', 'googleapis', 'com'].join('.'),
      path: `/v1beta/models/${modelName}:generateContent?key=` + encodeURIComponent(apiKey),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (apiRes) => {
      let raw = '';
      apiRes.on('data', c => raw += c);
      apiRes.on('end', () => {
        try {
          const d = JSON.parse(raw);
          const reply = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (reply) resolve({ ok: true, reply, model: modelName, inTok: Math.ceil(payload.length / 4), outTok: Math.ceil(reply.length / 4) });
          else resolve({ ok: false, err: d?.error?.message || raw });
        } catch (e) { resolve({ ok: false, err: 'Lỗi đọc dữ liệu AI.' }); }
      });
    });
    apiReq.on('error', e => resolve({ ok: false, err: e.message }));
    apiReq.write(payload);
    apiReq.end();
  });
}

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.post('/ping', (req, res) => {
  const sid = String(req.body.sid || '');
  if (sid) { activeSessions.set(sid, Date.now()); seenVisitors.add(sid); }
  const now = Date.now();
  for (const [k, t] of activeSessions.entries()) { if (now - t > 25000) activeSessions.delete(k); }
  res.json({ online: Math.max(1, activeSessions.size), total: Math.max(1, seenVisitors.size) });
});

app.post('/admin/get', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, config: aiConfig, cluster: { memMB, uptimeMin, avgMs, online: Math.max(1, activeSessions.size), totalUsers: Math.max(1, seenVisitors.size) } });
});

app.post('/admin/save', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  if (req.body.creator !== undefined) aiConfig.creator = String(req.body.creator).slice(0, 40);
  if (req.body.creatorAge !== undefined) aiConfig.creatorAge = String(req.body.creatorAge).slice(0, 20);
  if (req.body.creatorClass !== undefined) aiConfig.creatorClass = String(req.body.creatorClass).slice(0, 60);
  if (req.body.prompt !== undefined && req.body.prompt.trim()) aiConfig.prompt = String(req.body.prompt).slice(0, 3000);
  if (req.body.safetyOn !== undefined) aiConfig.safetyOn = Boolean(req.body.safetyOn);
  if (req.body.bannedWords !== undefined) aiConfig.bannedWords = String(req.body.bannedWords).slice(0, 500);
  if (req.body.maintenanceMode !== undefined) aiConfig.maintenanceMode = Boolean(req.body.maintenanceMode);
  if (req.body.maintenanceMsg !== undefined) aiConfig.maintenanceMsg = String(req.body.maintenanceMsg).slice(0, 300);
  if (req.body.clearLogs) { aiConfig.recentLogs = []; aiConfig.totalAsks = 0; aiConfig.totalLatency = 0; }
  res.json({ ok: true });
});

app.post('/ask', async (req, res) => {
  const t0 = Date.now();
  if (aiConfig.maintenanceMode && !req.body.isAdmin) return res.json({ reply: aiConfig.maintenanceMsg });
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (!history.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });
  if (!API_KEYS.length) return res.json({ reply: '❌ Chưa cài GEMINI_API_KEY trên Render!' });

  let recentHistory = [];
  for (const item of history.slice(-60)) {
    if (!item || !item.role || !Array.isArray(item.parts) || !item.parts.length) continue;
    const role = item.role === 'model' ? 'model' : 'user';
    if (recentHistory.length === 0 && role === 'model') continue;
    const prev = recentHistory[recentHistory.length - 1];
    if (prev && prev.role === role) prev.parts.push(...item.parts);
    else recentHistory.push({ role, parts: [...item.parts] });
  }
  while (recentHistory.length && recentHistory[recentHistory.length - 1].role !== 'user') recentHistory.pop();
  if (!recentHistory.length) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });

  const lastParts = recentHistory[recentHistory.length - 1].parts || [];
  const lastText = lastParts.map(p => p.text || '[Ảnh]').join(' ');

  if (aiConfig.safetyOn && aiConfig.bannedWords.trim()) {
    const hit = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean).find(w => lastText.toLowerCase().includes(w));
    if (hit) return res.json({ reply: `🛡️ Đã chặn từ khóa cấm: ${hit}`, debug: { latency: 5, model: 'Guardrail', inTok: 0, outTok: 10 } });
  }

  aiConfig.totalAsks++;
  const vnNow = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const extra = [aiConfig.creatorAge, aiConfig.creatorClass].filter(Boolean).join(' - ');
  const sysText = aiConfig.prompt + `\n(THỜI GIAN THỰC TẾ Ở VIỆT NAM: ${vnNow}. Luôn dựa vào ngày tháng năm thực tế này để trả lời đúng mùa và thời điểm hiện tại.)` + `\n(QUY TẮC NGUỒN GỐC: Chỉ trả lời tên là Nova AI khi hỏi "bạn tên gì". Chỉ nhắc người tạo là ${aiConfig.creator}${extra ? " (" + extra + ")" : ""} khi hỏi "ai tạo ra bạn". Không nhận nhầm sản phẩm của Google.)`;

  const temp = typeof req.body.temp === 'number' ? req.body.temp : 0.45;
  const topP = typeof req.body.topP === 'number' ? req.body.topP : 0.95;
  const maxTokens = 8192;
  const needSearch = /(tin tức|mới nhất|hôm nay|thời tiết|giá vàng|tỷ giá|kết quả bóng đá|2026|2027)/i.test(lastText);

  const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-2.0-flash'];
  let result = { ok: false, err: '' };

  for (const key of API_KEYS) {
    for (const m of models) {
      result = await callGemini(key, m, sysText, recentHistory, temp, topP, maxTokens, needSearch);
      if (!result.ok && needSearch) {
        result = await callGemini(key, m, sysText, recentHistory, temp, topP, maxTokens, false);
      }
      if (result.ok) break;
    }
    if (result.ok) break;
  }

  const ms = Date.now() - t0;
  aiConfig.totalLatency += ms;

  if (result.ok) {
    aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
    if (aiConfig.recentLogs.length > 30) aiConfig.recentLogs.pop();
    res.json({ reply: result.reply, debug: { latency: ms, model: result.model, inTok: result.inTok, outTok: result.outTok } });
  } else {
    res.json({ reply: '⏳ Hạn mức miễn phí của API Key vừa chạm giới hạn phút này. Bạn hãy chờ khoảng 30 giây rồi gửi lại (hoặc thêm biến GEMINI_API_KEY_2 trên Render để nhân đôi tốc độ)!' });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI MULTI-CLUSTER READY'));
