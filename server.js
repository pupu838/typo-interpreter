require('dotenv').config();
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// 初始化 SQLite 数据库
let db;
const dbSchema = `
  CREATE TABLE IF NOT EXISTS correct_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_base64 TEXT,
    question TEXT NOT NULL,
    ai_answer TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS error_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_base64 TEXT,
    question TEXT NOT NULL,
    ai_answer TEXT NOT NULL,
    correct_answer TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`;

try {
  db = new Database('database.sqlite');
  db.exec(dbSchema);
} catch (error) {
  console.warn('⚠️ 无法在当前目录写入 SQLite 数据库（通常是云服务只读文件系统引起）。已自动降级为 [纯内存数据库]，历史反馈记录会在容器重启时清空。', error.message);
  db = new Database(':memory:');
  db.exec(dbSchema);
}

// 内存存储（不写入磁盘）
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
// POST /api/analyze  —  调用豆包多模态 API 分析截图
// ============================================================
app.post('/api/analyze', upload.single('image'), async (req, res) => {
  try {
    const { question } = req.body;
    const imageFile = req.file;

    if (!question) return res.status(400).json({ error: '请输入问题' });

    const apiKey = process.env.DOUBAO_API_KEY;
    if (!apiKey) return res.status(500).json({ error: '服务器未配置豆包 API Key，请在后端环境部署时填写' });

    // 从数据库读取反面教材（最多 3 条），作为 Few-shot 提示
    const errorCases = db.prepare('SELECT question, ai_answer, correct_answer FROM error_cases ORDER BY RANDOM() LIMIT 3').all();
    let fewShotText = '';
    if (errorCases.length > 0) {
      fewShotText = '\n\n参考历史纠错案例（注意这些是之前被用户纠正过的错误解读，请引以为戒）：\n';
      errorCases.forEach((c, i) => {
        fewShotText += `案例${i + 1}：问题："${c.question}"，AI错误回答："${c.ai_answer}"，正确答案："${c.correct_answer}"\n`;
      });
    }

    // 构建消息内容
    const contentParts = [];

    if (imageFile) {
      const base64Image = imageFile.buffer.toString('base64');
      const mimeType = imageFile.mimetype || 'image/jpeg';
      contentParts.push({
        type: 'image_url',
        image_url: {
          url: `data:${mimeType};base64,${base64Image}`
        }
      });
    }

    contentParts.push({
      type: 'text',
      text: `你是一个专业的聊天消息纠错助手，擅长分析聊天消息中的错别字、拼音误触、键盘相邻键误触等语言错误，结合上下文推断说话人真实意图。

请根据提供的${imageFile ? '截图和' : ''}消息内容，回答用户的问题。重点关注：
1. 错别字（形近字、音近字）
2. 拼音输入法导致的选字错误
3. 键盘相邻按键误触（如把"你"打成"ni"但选错了字）
4. 缩写、省略、口语化表达
5. 联系上下文推断语义${fewShotText}

用户的问题是：${question}

请用以下格式回答：
**推测原意：** [用户实际想说的话]

**推断依据：** [为什么这样推断，分析了什么错误]

**置信度：** [高/中/低，以及理由]`
    });

    // 调用豆包 API（兼容 OpenAI 格式）
    const response = await fetch('https://ark.cn-beijing.volces.com/api/v3/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: process.env.DOUBAO_MODEL || 'doubao-1-5-pro-32k-250115',
        messages: [
          {
            role: 'user',
            content: contentParts
          }
        ],
        max_tokens: 1024,
        temperature: 0.3
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('豆包 API 错误:', errText);
      return res.status(502).json({ error: `豆包 API 调用失败: ${response.status}`, detail: errText });
    }

    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content || '无法获取回答';

    // 将图片 base64 一并返回给前端，供后续反馈存储
    const imageBase64 = imageFile ? imageFile.buffer.toString('base64') : null;

    res.json({ answer, imageBase64, question });
  } catch (err) {
    console.error('分析错误:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// POST /api/feedback  —  收集用户反馈，写入数据库
// ============================================================
app.post('/api/feedback', express.json(), (req, res) => {
  try {
    const { type, imageBase64, question, aiAnswer, correctAnswer } = req.body;

    if (!type || !question || !aiAnswer) {
      return res.status(400).json({ error: '缺少必要参数' });
    }

    if (type === 'correct') {
      db.prepare(
        'INSERT INTO correct_cases (image_base64, question, ai_answer) VALUES (?, ?, ?)'
      ).run(imageBase64 || null, question, aiAnswer);
      return res.json({ success: true, message: '已记录为正确案例，感谢反馈！' });
    }

    if (type === 'wrong') {
      if (!correctAnswer) return res.status(400).json({ error: '请填写正确答案' });
      db.prepare(
        'INSERT INTO error_cases (image_base64, question, ai_answer, correct_answer) VALUES (?, ?, ?, ?)'
      ).run(imageBase64 || null, question, aiAnswer, correctAnswer);
      return res.json({ success: true, message: '已记录为纠错案例，感谢反馈！下次会更准！' });
    }

    res.status(400).json({ error: '无效的反馈类型' });
  } catch (err) {
    console.error('反馈存储错误:', err);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// GET /api/stats  —  查看数据库统计（调试用）
// ============================================================
app.get('/api/stats', (req, res) => {
  const correct = db.prepare('SELECT COUNT(*) as count FROM correct_cases').get();
  const errors = db.prepare('SELECT COUNT(*) as count FROM error_cases').get();
  res.json({ correctCases: correct.count, errorCases: errors.count });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(\`🚀 服务已启动: http://0.0.0.0:\${PORT}\`);
  console.log(\`📦 数据库: database.sqlite\`);
  if (!process.env.DOUBAO_API_KEY) {
    console.warn('⚠️  警告：未配置 DOUBAO_API_KEY，请复制 .env.example 为 .env 并填入 API Key');
  }
});