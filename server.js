const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();
const activeSessions = new Map();
const seenVisitors = new Set();

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, chính xác cao, trả lời bằng tiếng Việt.
QUY TẮC BẮT BUỘC:
1. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn").
2. QUY TẮC GIẢI TOÁN & BÀI TẬP CHÍNH XÁC TUYỆT ĐỐI:
   - Trước khi viết bất kỳ chữ nào ra ngoài, bạn BẮT BUỘC phải mở thẻ <thought>...</thought> để đặt phép tính, giải chi tiết từng bước từ đầu đến cuối và thử lại kết quả ít nhất 2 lần để chắc chắn không tính nhầm.
   - Sau khi đóng thẻ </thought>, mới ghi **✅ Đáp án đúng: [kết quả đã kiểm tra kỹ]** ở dòng đầu tiên, rồi trình bày lời giải từng bước thật rõ ràng bên dưới.
3. TUYỆT ĐỐI KHÔNG dùng dấu $ hay lệnh LaTeX (\sqrt, \frac, \text, \{, \}). Viết ký hiệu Toán bằng ký tự chuẩn dễ đọc: √3, 1/2, ×, ÷, { }, ∈, ∉, ≠, ≤, ≥.
4. Trình bày khoa học, in đậm từ khóa quan trọng và chèn icon sinh động (✨, 🚀, 💡, 📌, ✅, 🎯...).`;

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
    { time: new Date().toLocaleTimeString('vi-VN'), q: '⚡ Trạm Kỹ Sư Pro v2.0 đã khởi động!', ms: 120 }
  ]
};

function requestGeminiModel(modelName, sysText, contents, temp, topP, maxTokens) {
  return new Promise((resolve) => {
        const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: sysText }] },
      contents,
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
      ],
      generationConfig: { temperature: temp, topP: topP, maxOutputTokens: maxTokens }
    });

    const apiReq = https.request({
      hostname: ['generativelanguage', 'googleapis', 'com'].join('.'),
      path: `/v1beta/models/${modelName}:generateContent?key=` + encodeURIComponent(API_KEY),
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
  res.json({ online: Math.max(1, activeSessions.size), total: Math.max(1, seenVisitors.size), maintenance: aiConfig.maintenanceMode });
});

app.post('/admin/get', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, config: aiConfig, cluster: { memMB, uptimeMin, avgMs, online: Math.max(1, activeSessions.size), totalUsers: Math.max(1, seenVisitors.size) } });
});

app.post('/admin/save', (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false, msg: 'Sai mật khẩu!' });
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

app.post('/admin/eval', async (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  if (!API_KEY) return res.json({ ok: true, score: 0, passed: 0, total: 4, ms: 0 });
  const t0 = Date.now();
  const tests = [
    { q: 'Tính: 25 * 4 + 15 = ? (Chỉ ghi số)', ok: a => a.includes('115') },
    { q: 'Thủ đô Việt Nam? (Chỉ ghi 2 chữ)', ok: a => /hà nội/i.test(a) },
    { q: 'Từ nào đúng chính tả: "long lanh" hay "lành lanh"?', ok: a => /long lanh/i.test(a) },
    { q: 'Trong JS, từ khóa nào khai báo hằng số? (const hay let)', ok: a => /const/i.test(a) }
  ];
  let passed = 0;
  for (const t of tests) {
    const r = await requestGeminiModel('gemini-3.5-flash-lite', 'Trả lời cực ngắn gọn.', [{ role: 'user', parts: [{ text: t.q }] }], 0.1, 0.9, 32);
    if (r.ok && t.ok(r.reply)) passed++;
  }
  res.json({ ok: true, score: Math.round((passed / tests.length) * 100), passed, total: tests.length, ms: Date.now() - t0 });
});

app.post('/ask', async (req, res) => {
  const t0 = Date.now();
  if (aiConfig.maintenanceMode && !req.body.isAdmin) {
    return res.json({ reply: aiConfig.maintenanceMsg });
  }
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (!history.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài biến GEMINI_API_KEY trên Render!' });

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
  const isDeep = Boolean(req.body.deepThink);
  const extra = [aiConfig.creatorAge, aiConfig.creatorClass].filter(Boolean).join(' - ');
  const deepRule = "\n[BẮT BUỘC]: Phải tính toán nháp đầy đủ từng bước trong thẻ <thought>...</thought> và kiểm tra lại kết quả trước khi viết đáp án cuối cùng!";
  const sysText = aiConfig.prompt + `\n(QUY TẮC NGUỒN GỐC: Chỉ trả lời tên là Nova AI khi hỏi "bạn tên gì". Chỉ nhắc người tạo là ${aiConfig.creator}${extra ? " (" + extra + ")" : ""} khi hỏi "ai tạo ra bạn". Không nhận nhầm sản phẩm của Google.)` + deepRule;

  const temp = isDeep ? 0.15 : (typeof req.body.temp === 'number' ? req.body.temp : 0.75);
  const topP = typeof req.body.topP === 'number' ? req.body.topP : 0.95;
  const maxTokens = 8192;

    let result = await requestGeminiModel('gemini-3.5-flash-lite', sysText, recentHistory, temp, topP, maxTokens);
  if (!result.ok) {
    await new Promise(r => setTimeout(r, 800));
    result = await requestGeminiModel('gemini-3.5-flash-lite', sysText, recentHistory, temp, topP, maxTokens);
  }
  if (result.ok && result.reply && result.reply.length > 20 && !/[.!?:)"'\]\d\w\u00C0-\u1EF9]$/.test(result.reply.trim())) {
    const contHist = [...recentHistory, { role: 'model', parts: [{ text: result.reply }] }, { role: 'user', parts: [{ text: 'Hãy viết tiếp ngay từ chỗ đang dở ở trên cho đến hết câu trả lời.' }] }];
    const part2 = await requestGeminiModel('gemini-3.5-flash-lite', sysText, contHist, temp, topP, maxTokens);
    if (part2.ok && part2.reply) result.reply += ' ' + part2.reply.trim();
  }

  const ms = Date.now() - t0;
  aiConfig.totalLatency += ms;

  if (result.ok) {
    aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
    if (aiConfig.recentLogs.length > 30) aiConfig.recentLogs.pop();
    res.json({ reply: result.reply, debug: { latency: ms, model: result.model + (isDeep ? ' (Deep)' : ''), inTok: result.inTok, outTok: result.outTok } });
  } else {
    res.json({ reply: '⏳ Máy chủ AI đang hơi đông, bạn bấm gửi lại giúp mình nhé! (' + result.err + ')' });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI ADMIN PRO V2 READY'));






