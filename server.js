const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const ADMIN_PASS = 'ADMIN2014';
const START_TIME = Date.now();
const activeSessions = new Map();
const seenVisitors = new Set();

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, chính xác cao.
QUY TẮC BẮT BUỘC:
1. Tự động nhận diện ngôn ngữ của người dùng (hoặc chữ trong ảnh): nếu dùng tiếng nào (Anh, Việt, Nhật, Hàn, Trung...) thì trả lời hoàn toàn bằng tiếng đó.
2. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi được hỏi trực tiếp).
3. Chỉ khi người dùng hỏi bài Toán, Tiếng Việt, câu đố hoặc trắc nghiệm mới ghi **✅ Đáp án đúng: [kết quả]** ở dòng đầu tiên rồi giải thích chi tiết bên dưới. Còn trò chuyện bình thường thì trả lời tự nhiên.
4. TUYỆT ĐỐI KHÔNG dùng dấu $ hay lệnh LaTeX (\sqrt, \frac, \text, \{, \}). Viết ký hiệu Toán chuẩn: √3, 1/2, ×, ÷, { }, ∈, ∉, ≠, ≤, ≥.
5. Trình bày khoa học, in đậm từ khóa quan trọng và chèn nhiều icon sinh động (✨, 🚀, 💡, 📌, ✅, 🎯...).`;

let aiConfig = {
  creator: 'Nguyễn Bùi Đức Kiên và Minh Nhật', creatorAge: '', creatorClass: '',
  prompt: RICH_STYLE_PROMPT, preferredModel: 'auto', broadcastMsg: '',
  safetyOn: true, bannedWords: '', maintenanceMode: false,
  maintenanceMsg: '🚧 Nova AI đang được nâng cấp hệ thống. Bạn vui lòng quay lại sau ít phút nhé!',
  mainPass2: 'ai hỏi', subAdminPass: 'minhnhat2014', subAdminPass2: 'minhnhat', subAdminName: 'Minh Nhật (Admin Phụ)', subAdminEnabled: true,
  adminChat: [{ role: 'main', sender: '👑 Admin Chính', text: 'Chào mừng đến với kênh liên lạc nội bộ!', time: new Date().toLocaleTimeString('vi-VN') }],
  totalAsks: 1, totalLatency: 120,
  recentLogs: [{ time: new Date().toLocaleTimeString('vi-VN'), q: '⚡ Máy chủ Nova AI v4.0 ổn định đã khởi động!', ms: 120 }]
};

function getApiKeys() {
  return [(process.env.GEMINI_API_KEY || '').trim(), (process.env.GEMINI_API_KEY_2 || '').trim()].filter(Boolean);
}

function checkRole(pass1, pass2) {
  const p1 = String(pass1 || '').trim().toLowerCase();
  const p2 = String(pass2 || '').trim().toLowerCase();
  const mainP2 = String(aiConfig.mainPass2 || 'kien2014').trim().toLowerCase();
  const subP1 = String(aiConfig.subAdminPass || 'minhnhat2014').trim().toLowerCase();
  const subP2 = String(aiConfig.subAdminPass2 || 'nhat2014').trim().toLowerCase();
  if (p1 === 'admin2014' && (!pass2 || p2 === mainP2 || p2 === 'ai hỏi' || p2 === 'ai hoi')) return 'main';
  if (aiConfig.subAdminEnabled && p1 === subP1 && (!pass2 || p2 === subP2)) return 'sub';
  return null;
}

function callGemini(apiKey, modelName, sysText, contents, temp, topP) {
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
      generationConfig: { temperature: temp, topP: topP, maxOutputTokens: 8192 }
    });

    const apiReq = https.request({
      hostname: ['generativelanguage', 'googleapis', 'com'].join('.'),
      path: '/v1beta/models/' + encodeURIComponent(modelName) + ':generateContent?key=' + encodeURIComponent(apiKey),
      method: 'POST',
      timeout: 25000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, (apiRes) => {
      let raw = '';
      apiRes.on('data', c => raw += c);
      apiRes.on('end', () => {
        try {
          const d = JSON.parse(raw);
          const reply = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (reply) resolve({ ok: true, reply, model: modelName, inTok: Math.ceil(payload.length / 4), outTok: Math.ceil(reply.length / 4) });
          else resolve({ ok: false, err: 'HTTP ' + apiRes.statusCode + ': ' + (d?.error?.message || raw.slice(0, 120)) });
        } catch (e) { resolve({ ok: false, err: 'HTTP ' + apiRes.statusCode }); }
      });
    });
    apiReq.on('timeout', () => { apiReq.destroy(); resolve({ ok: false, err: 'Timeout 25s' }); });
    apiReq.on('error', e => resolve({ ok: false, err: e.message }));
    apiReq.write(payload);
    apiReq.end();
  });
}

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.post('/ping', (req, res) => {
  const sid = String(req.body?.sid || '');
  if (sid) { activeSessions.set(sid, Date.now()); seenVisitors.add(sid); }
  const now = Date.now();
  for (const [k, t] of activeSessions.entries()) { if (now - t > 25000) activeSessions.delete(k); }
  res.json({ online: Math.max(1, activeSessions.size), total: Math.max(1, seenVisitors.size), broadcast: aiConfig.broadcastMsg });
});

app.post('/admin/get', (req, res) => {
  const role = checkRole(req.body?.pass, req.body?.pass2);
  if (!role) return res.json({ ok: false });
  const memMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const uptimeMin = Math.floor((Date.now() - START_TIME) / 60000);
  const avgMs = aiConfig.totalAsks ? Math.round(aiConfig.totalLatency / aiConfig.totalAsks) : 0;
  res.json({ ok: true, role, config: aiConfig, cluster: { memMB, uptimeMin, avgMs, keysCount: getApiKeys().length, online: Math.max(1, activeSessions.size), totalUsers: Math.max(1, seenVisitors.size) } });
});

app.post('/admin/chat', (req, res) => {
  const role = checkRole(req.body?.pass, req.body?.pass2);
  if (!role) return res.json({ ok: false });
  if (req.body.clear && role === 'main') aiConfig.adminChat = [];
  else if (req.body.text && String(req.body.text).trim()) {
    aiConfig.adminChat.push({ role, sender: role === 'main' ? '👑 Admin Chính' : ('🛡️ ' + (aiConfig.subAdminName || 'Admin Phụ')), text: String(req.body.text).trim().slice(0, 500), time: new Date().toLocaleTimeString('vi-VN') });
    if (aiConfig.adminChat.length > 60) aiConfig.adminChat.shift();
  }
  res.json({ ok: true, messages: aiConfig.adminChat });
});

app.post('/admin/save', (req, res) => {
  const role = checkRole(req.body?.pass, req.body?.pass2);
  if (!role) return res.json({ ok: false });
  if (req.body.broadcastMsg !== undefined) aiConfig.broadcastMsg = String(req.body.broadcastMsg).slice(0, 250);
  if (req.body.clearLogs) { aiConfig.recentLogs = []; aiConfig.totalAsks = 0; aiConfig.totalLatency = 0; }
  if (role === 'main') {
    if (req.body.creator !== undefined) aiConfig.creator = String(req.body.creator).slice(0, 60);
    if (req.body.preferredModel !== undefined) aiConfig.preferredModel = String(req.body.preferredModel).slice(0, 40);
    if (req.body.prompt !== undefined && req.body.prompt.trim()) aiConfig.prompt = String(req.body.prompt).slice(0, 3500);
    if (req.body.safetyOn !== undefined) aiConfig.safetyOn = Boolean(req.body.safetyOn);
    if (req.body.bannedWords !== undefined) aiConfig.bannedWords = String(req.body.bannedWords).slice(0, 500);
    if (req.body.maintenanceMode !== undefined) aiConfig.maintenanceMode = Boolean(req.body.maintenanceMode);
    if (req.body.maintenanceMsg !== undefined) aiConfig.maintenanceMsg = String(req.body.maintenanceMsg).slice(0, 250);
    if (req.body.subAdminEnabled !== undefined) aiConfig.subAdminEnabled = Boolean(req.body.subAdminEnabled);
    if (req.body.subAdminName !== undefined) aiConfig.subAdminName = String(req.body.subAdminName).slice(0, 40);
    if (req.body.mainPass2 !== undefined && req.body.mainPass2.trim()) aiConfig.mainPass2 = String(req.body.mainPass2).trim().slice(0, 30); if (req.body.subAdminPass !== undefined && req.body.subAdminPass.trim()) aiConfig.subAdminPass = String(req.body.subAdminPass).trim().slice(0, 30); if (req.body.subAdminPass2 !== undefined && req.body.subAdminPass2.trim()) aiConfig.subAdminPass2 = String(req.body.subAdminPass2).trim().slice(0, 30);
    if (req.body.resetDefault) {
      aiConfig.prompt = RICH_STYLE_PROMPT;
      aiConfig.preferredModel = 'auto';
      aiConfig.maintenanceMode = false;
      aiConfig.bannedWords = '';
    }
  }
  res.json({ ok: true });
});

app.post('/ask', async (req, res) => {
  try {
    const t0 = Date.now();
    const keys = getApiKeys();
    if (!keys.length) return res.json({ reply: '❌ Chưa cài biến GEMINI_API_KEY trên Render!' });
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    if (!history.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });

    let recentHistory = [];
    for (const item of history.slice(-40)) {
      if (!item || !item.role || !Array.isArray(item.parts) || !item.parts.length) continue;
      const role = item.role === 'model' ? 'model' : 'user';
      if (recentHistory.length === 0 && role === 'model') continue;
      const prev = recentHistory[recentHistory.length - 1];
      if (prev && prev.role === role) prev.parts.push(...item.parts);
      else recentHistory.push({ role, parts: [...item.parts] });
    }
    while (recentHistory.length && recentHistory[recentHistory.length - 1].role !== 'user') recentHistory.pop();
    if (!recentHistory.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });

        if (aiConfig.maintenanceMode && !req.body?.isAdmin) return res.json({ reply: aiConfig.maintenanceMsg });
    const lastText = (recentHistory[recentHistory.length - 1]?.parts || []).map(p => p.text || '[Ảnh]').join(' ');
    if (aiConfig.bannedWords && aiConfig.bannedWords.trim()) {
      const bads = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
      if (bads.some(w => lastText.toLowerCase().includes(w))) return res.json({ reply: '🛡️ Tin nhắn chứa từ khóa bị hạn chế bởi Quản trị viên.' });
    }
    aiConfig.totalAsks++;
    const vnNow = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        const sysText = aiConfig.prompt
      + `\n(THỜI GIAN VIỆT NAM: ${vnNow}.)`
      + `\n(QUY TẮC DANH TÍNH TUYỆT ĐỐI: 1. CHỈ khi người dùng hỏi trực tiếp "bạn được ai tạo ra" hoặc "ai tạo ra Nova AI" mới được trả lời là do ${aiConfig.creator} tạo ra, ngày thành lập 21/12/2026. TUYỆT ĐỐI KHÔNG nhắc tuổi, lớp hay bất kỳ thông tin cá nhân nào khác. 2. Nếu người dùng hỏi về một trò chơi, ứng dụng hay sự vật bên ngoài mà bạn không có thông tin chính xác, hãy trả lời thẳng thắn là "Tôi không biết" — TUYỆT ĐỐI KHÔNG tự nhận hay nhắc lại câu "Tôi được tạo bởi..." khi người dùng không hỏi về nguồn gốc của bạn.)`;

    const temp = typeof req.body.temp === 'number' ? req.body.temp : 0.45;
    const topP = typeof req.body.topP === 'number' ? req.body.topP : 0.95;

    const result = await callGemini(keys[0], (aiConfig.preferredModel && aiConfig.preferredModel !== 'auto') ? aiConfig.preferredModel : 'gemini-3.5-flash-lite', sysText, recentHistory, temp, topP);
    const ms = Date.now() - t0;
    aiConfig.totalLatency += ms;

    if (result.ok) {
      aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
      if (aiConfig.recentLogs.length > 30) aiConfig.recentLogs.pop();
      res.json({ reply: result.reply, debug: { latency: ms, model: result.model, inTok: result.inTok, outTok: result.outTok } });
    } else {
      res.json({ reply: '❌ Lỗi Google API: ' + (result.err || 'Không rõ') });
    }
  } catch (fatal) {
    res.json({ reply: '❌ Lỗi xử lý máy chủ: ' + fatal.message });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI V4 ROCK SOLID READY'));




