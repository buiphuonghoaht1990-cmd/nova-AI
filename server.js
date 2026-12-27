const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEYS = [(process.env.GEMINI_API_KEY || '').trim(), (process.env.GEMINI_API_KEY_2 || '').trim()].filter(Boolean);
const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();
const activeSessions = new Map();
const seenVisitors = new Set();

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, chính xác cao, tự động nhận diện ngôn ngữ của người dùng: nếu người dùng nhắn tin hoặc gửi ảnh chứa nội dung bằng ngôn ngữ nào (tiếng Anh, Nhật, Hàn, Trung, Pháp, Việt...), BẮT BUỘC phải trả lời hoàn toàn bằng chính ngôn ngữ đó (nếu không rõ ngôn ngữ mới dùng tiếng Việt).
QUY TẮC BẮT BUỘC:
1. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn").
2. CHỈ KHI người dùng hỏi bài tập Toán, Tiếng Việt, câu đố hoặc trắc nghiệm mới ghi Hãy suy nghĩ thật kỹ rồi ghi **✅ Đáp án đúng: [kết quả]** ở dòng đầu tiên. Còn nếu người dùng chỉ chào hỏi, trò chuyện bình thường (như "alo", "xin chào"...) thì trả lời tự nhiên, thân thiện, TUYỆT ĐỐI KHÔNG ghi "Đáp án đúng".
3. TUYỆT ĐỐI KHÔNG viết thẻ <thought> ra câu trả lời, không dùng dấu $ hay lệnh LaTeX (\sqrt, \frac, \text, \{, \}). Viết ký hiệu Toán bằng ký tự chuẩn: √3, 1/2, ×, ÷, { }, ∈, ∉, ≠, ≤, ≥.
4. Trình bày khoa học, in đậm từ khóa quan trọng và chèn nhiều icon sinh động (✨, 🚀, 💡, 📌, ✅, 🎯...).`;

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên', creatorAge: '12 tuổi', creatorClass: 'Lớp 6',
  prompt: RICH_STYLE_PROMPT, preferredModel: 'auto', broadcastMsg: '',
  safetyOn: true, bannedWords: '', maintenanceMode: false,
  maintenanceMsg: '🚧 Nova AI đang được kỹ sư nâng cấp hệ thống. Bạn vui lòng quay lại sau ít phút nhé!',
  subAdminPass: 'minhnhat2014', subAdminName: 'Minh Nhật (Admin Phụ)', subAdminEnabled: true,
  adminChat: [{ role: 'main', sender: '👑 Admin Chính', text: 'Chào mừng Minh Nhật đến với kênh liên lạc nội bộ!', time: new Date().toLocaleTimeString('vi-VN') }],
  totalAsks: 1, totalLatency: 120,
  recentLogs: [{ time: new Date().toLocaleTimeString('vi-VN'), q: '⚡ Hệ thống Nova AI & Admin Phụ đã sẵn sàng!', ms: 120 }]
};

function checkRole(pass) {
  const p = String(pass || '').trim().toLowerCase();
  if (p === 'admin2014') return 'main';
  if (aiConfig.subAdminEnabled && p === String(aiConfig.subAdminPass || 'minhnhat2014').trim().toLowerCase()) return 'sub';
  return null;
}
function callGemini(apiKey, modelName, sysText, contents, temp, topP, maxTokens, useSearch) {
  return new Promise((resolve) => {
    const bodyObj = {
      systemInstruction: { parts: [{ text: sysText }] }, contents,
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
        const isAqKey = apiKey.startsWith('AQ.');
    const reqHost = isAqKey ? ['aiplatform','googleapis','com'].join('.') : ['generativelanguage','googleapis','com'].join('.');
    const reqPath = isAqKey
      ? `/v1/publishers/google/models/${modelName}:generateContent?key=` + encodeURIComponent(apiKey)
      : `/v1beta/models/${modelName}:generateContent?key=` + encodeURIComponent(apiKey);
    const apiReq = https.request({
      hostname: reqHost,
      path: reqPath,
      method: 'POST', timeout: 15000, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (apiRes) => {
      let raw = ''; apiRes.on('data', c => raw += c);
      apiRes.on('end', () => {
        try {
          const d = JSON.parse(raw); const reply = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (reply) resolve({ ok: true, reply, model: modelName, inTok: Math.ceil(payload.length / 4), outTok: Math.ceil(reply.length / 4) });
          else resolve({ ok: false, err: d?.error?.message || raw });
        } catch (e) { resolve({ ok: false, err: 'Lỗi đọc dữ liệu AI.' }); }
      });
    });
    apiReq.on('timeout', () => { apiReq.destroy(); resolve({ ok: false, err: 'Timeout' }); }); apiReq.on('error', e => resolve({ ok: false, err: e.message })); apiReq.write(payload); apiReq.end();
  });
}

app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'index.html')); });
app.post('/ping', (req, res) => {
  const sid = String(req.body.sid || ''); if (sid) { activeSessions.set(sid, Date.now()); seenVisitors.add(sid); }
  const now = Date.now(); for (const [k, t] of activeSessions.entries()) { if (now - t > 25000) activeSessions.delete(k); }
  res.json({ online: Math.max(1, activeSessions.size), total: Math.max(1, seenVisitors.size), broadcast: aiConfig.broadcastMsg });
});
app.post('/admin/get', (req, res) => {
  const role = checkRole(req.body.pass);
  if (!role) return res.json({ ok: false });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, role, config: aiConfig, cluster: { memMB, uptimeMin, avgMs, keysCount: API_KEYS.length, online: Math.max(1, activeSessions.size), totalUsers: Math.max(1, seenVisitors.size) } });
});
app.post('/admin/chat', (req, res) => {
  const role = checkRole(req.body.pass);
  if (!role) return res.json({ ok: false });
  if (req.body.clear && role === 'main') aiConfig.adminChat = [];
  else if (req.body.text && String(req.body.text).trim()) {
    aiConfig.adminChat.push({ role, sender: role === 'main' ? '👑 Admin Chính' : ('🛡️ ' + (aiConfig.subAdminName || 'Admin Phụ')), text: String(req.body.text).trim().slice(0, 500), time: new Date().toLocaleTimeString('vi-VN') });
    if (aiConfig.adminChat.length > 60) aiConfig.adminChat.shift();
  }
  res.json({ ok: true, messages: aiConfig.adminChat });
});
app.post('/admin/save', (req, res) => {
  if (checkRole(req.body.pass) !== 'main') return res.json({ ok: false });
  if (req.body.creator !== undefined) aiConfig.creator = String(req.body.creator).slice(0, 40);
  if (req.body.creatorAge !== undefined) aiConfig.creatorAge = String(req.body.creatorAge).slice(0, 20);
  if (req.body.creatorClass !== undefined) aiConfig.creatorClass = String(req.body.creatorClass).slice(0, 60);
  if (req.body.prompt !== undefined && req.body.prompt.trim()) aiConfig.prompt = String(req.body.prompt).slice(0, 3000);
  if (req.body.preferredModel !== undefined) aiConfig.preferredModel = String(req.body.preferredModel);
  if (req.body.broadcastMsg !== undefined) aiConfig.broadcastMsg = String(req.body.broadcastMsg).slice(0, 200);
  if (req.body.safetyOn !== undefined) aiConfig.safetyOn = Boolean(req.body.safetyOn);
  if (req.body.bannedWords !== undefined) aiConfig.bannedWords = String(req.body.bannedWords).slice(0, 500);
  if (req.body.maintenanceMode !== undefined) aiConfig.maintenanceMode = Boolean(req.body.maintenanceMode);
  if (req.body.maintenanceMsg !== undefined) aiConfig.maintenanceMsg = String(req.body.maintenanceMsg).slice(0, 300);
  if (req.body.subAdminEnabled !== undefined) aiConfig.subAdminEnabled = Boolean(req.body.subAdminEnabled);
  if (req.body.subAdminName !== undefined) aiConfig.subAdminName = String(req.body.subAdminName).trim().slice(0, 30) || 'Admin Phụ';
  if (req.body.subAdminPass !== undefined && String(req.body.subAdminPass).trim()) aiConfig.subAdminPass = String(req.body.subAdminPass).trim().slice(0, 40);
  if (req.body.clearLogs) { aiConfig.recentLogs = []; aiConfig.totalAsks = 0; aiConfig.totalLatency = 0; }
  res.json({ ok: true });
});

app.post('/ask', async (req, res) => {
  const t0 = Date.now();
  if (aiConfig.maintenanceMode && !req.body.isAdmin) return res.json({ reply: aiConfig.maintenanceMsg });
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (!history.length || !API_KEYS.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });
  let recentHistory = [];
  for (const item of history.slice(-60)) {
    if (!item || !item.role || !Array.isArray(item.parts) || !item.parts.length) continue;
    const role = item.role === 'model' ? 'model' : 'user';
    if (recentHistory.length === 0 && role === 'model') continue;
    const prev = recentHistory[recentHistory.length - 1];
    if (prev && prev.role === role) prev.parts.push(...item.parts); else recentHistory.push({ role, parts: [...item.parts] });
  }
  while (recentHistory.length && recentHistory[recentHistory.length - 1].role !== 'user') recentHistory.pop();
  const lastText = (recentHistory[recentHistory.length - 1]?.parts || []).map(p => p.text || '[Ảnh]').join(' ');
  if (aiConfig.safetyOn && aiConfig.bannedWords.trim()) {
    const hit = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean).find(w => lastText.toLowerCase().includes(w));
    if (hit) return res.json({ reply: `🛡️ Đã chặn từ khóa cấm: ${hit}`, debug: { latency: 5, model: 'Guardrail', inTok: 0, outTok: 10 } });
  }
  aiConfig.totalAsks++;
  const vnNow = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const extra = [aiConfig.creatorAge, aiConfig.creatorClass].filter(Boolean).join(' - ');
  const sysText = aiConfig.prompt + `\n(THỜI GIAN VIỆT NAM: ${vnNow}.)` + `\n(NGUỒN GỐC: Chỉ trả lời tên Nova AI khi hỏi tên. Chỉ nhắc ${aiConfig.creator}${extra ? " (" + extra + ")" : ""} khi hỏi ai tạo ra bạn, ngày thành lập đầu tiên là 21/12/2026.)`;
  const temp = typeof req.body.temp === 'number' ? req.body.temp : 0.45, topP = typeof req.body.topP === 'number' ? req.body.topP : 0.95;
  const needSearch = /(tin tức|mới nhất|hôm nay|thời tiết|giá vàng|tỷ giá|2026|2027)/i.test(lastText);
  const defaultModels = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  const models = aiConfig.preferredModel !== 'auto' ? [aiConfig.preferredModel, ...defaultModels.filter(x => x !== aiConfig.preferredModel)] : defaultModels;
  let result = { ok: false };
  for (const key of API_KEYS) {
    for (const m of models) {
      result = await callGemini(key, m, sysText, recentHistory, temp, topP, 8192, needSearch);
      if (!result.ok && needSearch) result = await callGemini(key, m, sysText, recentHistory, temp, topP, 8192, false);
          if (result.ok) {
      let fullReply = result.reply.trim();
      if (!/[.!?:)"'\]\}>*`~]$/.test(fullReply) && fullReply.length > 15) {
        const contHist = [...recentHistory, { role: 'model', parts: [{ text: fullReply }] }, { role: 'user', parts: [{ text: 'Viết tiếp nốt phần câu đang bị ngắt dở ở trên (chỉ viết phần còn thiếu, không lặp lại).' }] }];
        const res2 = await callGemini(key, m, sysText, contHist, temp, topP, 8192, false);
        if (res2.ok && res2.reply) fullReply += ' ' + res2.reply.trim();
      }
      result.reply = fullReply;
      break;
    }
    }
        if (result.ok) {
      let fullReply = result.reply.trim();
      if (!/[.!?:)"'\]\}>*`~]$/.test(fullReply) && fullReply.length > 15) {
        const contHist = [...recentHistory, { role: 'model', parts: [{ text: fullReply }] }, { role: 'user', parts: [{ text: 'Viết tiếp nốt phần câu đang bị ngắt dở ở trên (chỉ viết phần còn thiếu, không lặp lại).' }] }];
        const res2 = await callGemini(key, m, sysText, contHist, temp, topP, 8192, false);
        if (res2.ok && res2.reply) fullReply += ' ' + res2.reply.trim();
      }
      result.reply = fullReply;
      break;
    }
  }
  const ms = Date.now() - t0; aiConfig.totalLatency += ms;
  if (result.ok) {
    aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
    if (aiConfig.recentLogs.length > 30) aiConfig.recentLogs.pop();
    res.json({ reply: result.reply, debug: { latency: ms, model: result.model, inTok: result.inTok, outTok: result.outTok } });
  } else res.json({ reply: '❌ Lỗi Google API: ' + (result.err || 'Kiểm tra lại GEMINI_API_KEY') });
});
app.listen(process.env.PORT || 4000, () => console.log('NOVA AI FINAL SERVER READY'));





// v163222






