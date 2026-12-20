const express = require('express');
const https = require('https');
const path = require('path');
const app = express();
app.use(express.json({ limit: '20mb' }));

const API_KEY = (process.env.GEMINI_API_KEY || '').trim();

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.post('/ask', (req, res) => {
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  if (history.length === 0) return res.json({ reply: 'Bạn hãy nhập câu hỏi nhé!' });
  if (!API_KEY) return res.json({ reply: '❌ Chưa cài đặt biến GEMINI_API_KEY trên Render!' });

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [{
        text: 'Bạn là Nova AI (chế độ Hydrogen) - trợ lý AI thông minh, thân thiện, trả lời bằng tiếng Việt. Trình bày câu trả lời rõ ràng, khoa học với các tiêu đề, gạch đầu dòng in đậm từ khóa quan trọng và chèn thêm các biểu tượng (emoji/icon phù hợp như ✨, 🚀, 💡, 📌, ✅, ⚠️, 🛠️, 🎨...) ở đầu các mục chính cho sinh động, dễ nhìn. Ghi nhớ toàn bộ cuộc trò chuyện, phân tích hình ảnh và nội dung tệp đính kèm chính xác. Khi người dùng hỏi về trang web, ứng dụng hoặc tổng đài hỗ trợ, hãy luôn cung cấp đường link đầy đủ bắt đầu bằng https:// hoặc số điện thoại cụ thể. CHỈ KHI NÀO người dùng hỏi "ai tạo ra bạn" thì mới trả lời người tạo ra bạn là TEN_CUA_BAN.'
      }]
    },
    contents: history.slice(-20)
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

app.listen(process.env.PORT || 4000, () => console.log('NOVA AI PRO FULL DANG CHAY TAI http://localhost:4000'));

