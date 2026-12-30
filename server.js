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
      generationConfig: { temperature: temp, topP: topP, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } }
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
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();

    const rawKeys = process.env.GEMINI_API_KEY || process.env.GEMINI_KEYS || '';
  const keys = rawKeys.split(/[\s,;]+/).map(k => k.replace(/['"`]/g, '').trim()).filter(k => k.startsWith('AIza'));
  if (!keys.length) return res.end('⚠️ Chưa có API Key hợp lệ (bắt đầu bằng AIza...) trong mục Environment -> GEMINI_API_KEY trên Render.');

  const recentHistory = (req.body?.history || []).slice(-12);
  if (aiConfig.maintenanceMode && !req.body?.isAdmin) return res.end(aiConfig.maintenanceMsg);

  const lastText = (recentHistory[recentHistory.length - 1]?.parts || []).map(p => p.text || '[Ảnh]').join(' ');
  if (aiConfig.bannedWords && aiConfig.bannedWords.trim()) {
    const bads = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
    if (bads.some(w => lastText.toLowerCase().includes(w))) return res.end('🛡️ Tin nhắn chứa từ khóa bị hạn chế.');
  }

    let webContext = '';
  const urlMatch = lastText.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    try {
      const pageRes = await fetch(urlMatch[0], { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const cleanTxt = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4500);
        webContext = `\n[NỘI DUNG TRANG WEB NGƯỜI DÙNG GỬI (${urlMatch[0]}): Tiêu đề: "${titleM ? titleM[1].trim() : ''}" | Nội dung: ${cleanTxt}]`;
      }
    } catch (e) {}
  }
  const vnNow = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const sysText = aiConfig.prompt + webContext
    + `\n(THỜI GIAN VIỆT NAM: ${vnNow}.)`
    + `\n(QUY TẮC DANH TÍNH: 1. Chỉ khi được hỏi trực tiếp "ai tạo ra bạn" mới trả lời là do ${aiConfig.creator} tạo ra, ngày 21/12/2026. Không nhắc tuổi hay lớp. 2. Nếu không biết nguồn gốc vật/game bên ngoài, trả lời "Tôi không biết". 3. BẢN QUYỀN ÂM NHẠC: Không tự bịa hoặc chép nguyên văn toàn bộ lời bài hát có bản quyền; hãy nêu rõ tên bài hát, tác giả/ca sĩ, tóm tắt nội dung và chỉ trích dẫn 1-2 câu điệp khúc chính xác.)`;

    const domain = 'generativelanguage.' + 'googleapis.com';
  let models = (aiConfig.preferredModel && aiConfig.preferredModel !== 'auto')
    ? [aiConfig.preferredModel, 'gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.5-pro']
    : ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.5-pro'];

  try {
    const listRes = await fetch('https://' + domain + '/v1beta/models?key=' + keys[0]);
    if (listRes.ok) {
      const listData = await listRes.json();
      const liveModels = (listData.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /^models\/gemini-(2\.5|3)/.test(m.name) && !/image|tts|robotics|computer|live|exp/i.test(m.name))
        .map(m => m.name.replace('models/', ''))
        .sort((a, b) => (b.includes('flash') ? 1 : 0) - (a.includes('flash') ? 1 : 0));
      models = [...new Set([...models, ...liveModels])];
    }
  } catch (e) {}

  const temp = typeof req.body?.temp === 'number' ? req.body.temp : 0.45;
  const topP = typeof req.body?.topP === 'number' ? req.body.topP : 0.95;

  let fullReply = '';
  let lastErr = '';
  let workHistory = JSON.parse(JSON.stringify(recentHistory));
  const t0 = Date.now();
  for (let loop = 0; loop < 4; loop++) {
    let chunkAdded = '';
    let gotStream = false;

    for (const mName of models) {
      for (const key of keys) {
        try {
          const url = 'https://' + domain + '/v1beta/models/' + mName + ':streamGenerateContent?alt=sse&key=' + key;
          const apiRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: sysText }] },
              contents: workHistory, tools: [{ googleSearch: {} }],
              generationConfig: { temperature: temp, topP: topP, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } }
            })
          });

          if (!apiRes.ok) {
            lastErr = await apiRes.text();
            continue;
          }

          const reader = apiRes.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';

          const parseLine = (line) => {
            const clean = line.trim();
            if (!clean.startsWith('data:')) return;
            const jsonStr = clean.slice(5).trim();
            if (!jsonStr || jsonStr === '[DONE]') return;
            try {
              const obj = JSON.parse(jsonStr);
              const parts = obj.candidates?.[0]?.content?.parts || [];
              for (const p of parts) {
                if (p.text && !p.thought) {
                  gotStream = true;
                  chunkAdded += p.text;
                  fullReply += p.text;
                  res.write(p.text);
                }
              }
            } catch (e) {}
          };

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) parseLine(line);
          }
          if (buf.trim()) parseLine(buf);
          if (gotStream) break;
        } catch (err) {
          lastErr = err.message;
        }
      }
      if (gotStream) break;
    }

    const trimmedEnd = fullReply.trim();
    const isComplete = /[.!?…"'”\)\]`*]$/.test(trimmedEnd);
    if (gotStream && chunkAdded.length > 0 && !isComplete) {
      workHistory.push({ role: 'model', parts: [{ text: chunkAdded }] });
      workHistory.push({ role: 'user', parts: [{ text: 'Viết tiếp ngay từ chữ cuối cùng bạn vừa dừng, không lặp lại từ đầu.' }] });
    } else {
      break;
    }
  }

  if (!fullReply) {
    res.write('⚠️ Lỗi API Google: ' + (lastErr.slice(0, 140) || 'Không nhận được phản hồi'));
  } else {
    const ms = Date.now() - t0;
    aiConfig.totalAsks++; aiConfig.totalLatency += ms;
    aiConfig.recentLogs.unshift({ time: vnNow.split(' ')[0], q: lastText.slice(0, 60), ms });
    if (aiConfig.recentLogs.length > 30) aiConfig.recentLogs.pop();
  }
  res.end();
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI V4 ROCK SOLID READY'));



















