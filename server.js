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

const RICH_STYLE_PROMPT = `Bạn là trợ lý AI thông minh, toàn năng, trả lời bằng tiếng Việt.
QUY TẮC TRẢ LỜI BẮT BUỘC (ÁP DỤNG CHO MỌI CUỘC TRÒ CHUYỆN):
1. Đi thẳng vào trọng tâm câu hỏi, KHÔNG chào hỏi rườm rà, KHÔNG tự giới thiệu tên hay nhắc đến người tạo ra bạn (trừ khi người dùng trực tiếp hỏi "bạn tên gì" hoặc "ai tạo ra bạn").
2. Trả lời thật đầy đủ, chi tiết, sâu sắc và trọn vẹn mọi khía cạnh của vấn đề, tuyệt đối không viết cụt lủn hay bỏ lửng giữa chừng.
3. Trình bày cực kỳ khoa học, bắt mắt: chia các mục bằng tiêu đề rõ ràng, dùng gạch đầu dòng với từ khóa **in đậm** ở đầu mỗi ý, và chèn nhiều biểu tượng (emoji/icon phù hợp như ✨, 🚀, 💡, 📌, ✅, 🔥, 🎯, 🛠️, 📚, 🌟...) ở đầu tiêu đề và các ý chính.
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
    { time: new Date().toLocaleTimeString('vi-VN'), q: '⚡ Hệ thống Nova AI & Trạm Kỹ Sư đã sẵn sàng!', topic: 'Hệ thống', ms: 120 }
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
      generationConfig: { temperature: temp, topP: topP, maxOutputTokens: 8192 }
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
                    const cand = d?.candidates?.[0];
          const reply = cand?.content?.parts?.[0]?.text;
          if (reply) resolve({ ok: true, reply, finish: cand?.finishReason || 'STOP', model: modelName, inTok: Math.ceil(payload.length / 4), outTok: Math.ceil(reply.length / 4) });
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
  if (sid) {
    activeSessions.set(sid, Date.now());
    seenVisitors.add(sid);
  }
  const now = Date.now();
  for (const [k, t] of activeSessions.entries()) {
    if (now - t > 25000) activeSessions.delete(k);
  }
  res.json({ online: Math.max(1, activeSessions.size), total: Math.max(1, seenVisitors.size) });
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
  if (req.body.clearLogs) { aiConfig.recentLogs = []; aiConfig.totalAsks = 0; aiConfig.totalLatency = 0; }
  res.json({ ok: true });
});

app.post('/admin/eval', async (req, res) => {
  if (req.body.pass !== ADMIN_PASS) return res.json({ ok: false });
  if (!API_KEY) return res.json({ ok: true, score: 0, passed: 0, total: 2, ms: 0 });
  const t0 = Date.now();
  const r1 = await requestGeminiModel('gemini-3.5-flash-lite', 'Chỉ trả lời 1 con số.', [{ role: 'user', parts: [{ text: '25 * 4 + 15 = ?' }] }], 0.1, 0.9, 32);
  const r2 = await requestGeminiModel('gemini-3.5-flash-lite', 'Chỉ trả lời 2 chữ.', [{ role: 'user', parts: [{ text: 'Thủ đô Việt Nam?' }] }], 0.1, 0.9, 32);
  let passed = 0;
  if (r1.ok && r1.reply.includes('115')) passed++;
  if (r2.ok && /hà nội/i.test(r2.reply)) passed++;
  res.json({ ok: true, score: Math.round((passed / 2) * 100), passed, total: 2, ms: Date.now() - t0 });
});

app.post('/ask', async (req, res) => {
  const t0 = Date.now();
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (!history.length) return res.json({ reply: 'Hãy nhập câu hỏi!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài biến GEMINI_API_KEY trên Render!' });

  let recentHistory = [];
  for (const item of history.slice(-60)) {
    if (!item || !item.role || !Array.isArray(item.parts) || !item.parts.length) continue;
    const role = item.role === 'model' ? 'model' : 'user';
    if (recentHistory.length === 0 && role === 'model') continue;
    const prev = recentHistory[recentHistory.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...item.parts);
    } else {
      recentHistory.push({ role, parts: [...item.parts] });
    }
  }
  while (recentHistory.length && recentHistory[recentHistory.length - 1].role !== 'user') {
    recentHistory.pop();
  }
  if (!recentHistory.length) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });

  const lastParts = recentHistory[recentHistory.length - 1].parts || [];
  const lastText = lastParts.map(p => p.text || '[Ảnh]').join(' ');

  if (aiConfig.safetyOn && aiConfig.bannedWords.trim()) {
    const hit = aiConfig.bannedWords.split(',').map(w => w.trim().toLowerCase()).filter(Boolean).find(w => lastText.toLowerCase().includes(w));
    if (hit) return res.json({ reply: `🛡️ Đã chặn từ khóa cấm: ${hit}`, debug: { latency: 5, model: 'Guardrail', inTok: 0, outTok: 10, safety: 'BLOCKED' } });
  }

  aiConfig.totalAsks++;
  const extra = [aiConfig.creatorAge, aiConfig.creatorClass].filter(Boolean).join(' - ');
  const sysText = aiConfig.prompt + `\n(QUY TẮC NGUỒN GỐC NGHIÊM NGẶT:\n- Nếu người dùng chỉ hỏi "bạn tên gì", chỉ trả lời "Tôi tên là Nova AI", TUYỆT ĐỐI KHÔNG nhắc tên người tạo ra bạn.\n- CHỈ KHI NÀO người dùng hỏi rõ "ai tạo ra bạn", "cha đẻ của bạn là ai" hoặc "ai tạo ra Nova AI" thì mới trả lời người tạo ra bạn là ${aiConfig.creator}${extra ? " (" + extra + ")" : ""}.\n- Nếu người dùng hỏi ai tạo ra Google, Gemini hay sản phẩm khác, hãy trả lời đúng sự thật lịch sử, không nhận nhầm là ${aiConfig.creator}.)`;

  const isDeep = Boolean(req.body.deepThink);
  const temp = isDeep ? 0.15 : (typeof req.body.temp === 'number' ? req.body.temp : 0.75);
  const topP = typeof req.body.topP === 'number' ? req.body.topP : 0.95;
  const maxTokens = typeof req.body.maxTokens === 'number' ? req.body.maxTokens : 8192;

  const deepInstruction = isDeep
    ? `\n\n[CHẾ ĐỘ SUY LUẬN SÂU ĐANG BẬT - BẮT BUỘC TUÂN THỦ]:
Trước khi đưa ra câu trả lời chính thức, bạn PHẢI thực hiện quá trình nháp, suy luận logic từng bước và tự kiểm tra lại toàn bộ đáp án (đặc biệt là tính toán Toán học, chính tả, từ ghép/từ láy tiếng Việt, hình ảnh nối cột) bên trong cặp thẻ <thought>...</thought>.
- Hãy kiểm tra kỹ từng cặp từ xem có tồn tại trong từ điển tiếng Việt chuẩn không (ví dụ: "long lanh" đúng, "làm nghề" đúng, "niên thiếu" đúng, tuyệt đối không ghép từ vô nghĩa như "lành lanh").
- Sau khi đóng thẻ </thought>, mới viết câu trả lời chính thức thật rõ ràng, chính xác 100%, dễ hiểu.`
    : '';

  const finalSysText = sysText + deepInstruction;

  let result = await requestGeminiModel('gemini-3.5-flash-lite', finalSysText, recentHistory, temp, topP, maxTokens);
  if (!result.ok) {
    await new Promise(r => setTimeout(r, 800));
    result = await requestGeminiModel('gemini-3.5-flash-lite', finalSysText, recentHistory, temp, topP, maxTokens);
  }

  const ms = Date.now() - t0;
  aiConfig.totalLatency += ms;

  if (result.ok) {
    aiConfig.recentLogs.unshift({ time: new Date().toLocaleTimeString('vi-VN'), q: lastText.slice(0, 60), ms });
    if (aiConfig.recentLogs.length > 20) aiConfig.recentLogs.pop();
    res.json({
      reply: result.reply,
      debug: { latency: ms, model: result.model + (isDeep ? ' (Deep Think)' : ''), inTok: result.inTok, outTok: result.outTok, safety: 'PASS' }
    });
  } else {
    res.json({ reply: '⏳ Máy chủ AI đang hơi đông, bạn bấm gửi lại giúp mình nhé! (' + result.err + ')' });
  }
});

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI PRO MAX READY'));


