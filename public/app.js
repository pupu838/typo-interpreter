// DOM Elements
const imageInput = document.getElementById('imageInput');
const dropZone = document.getElementById('dropZone');
const dropContent = document.getElementById('dropContent');
const previewWrapper = document.getElementById('previewWrapper');
const previewImg = document.getElementById('previewImg');
const removeImgBtn = document.getElementById('removeImg');

const questionInput = document.getElementById('questionInput');
const analyzeBtn = document.getElementById('analyzeBtn');
const analyzeBtnText = document.getElementById('analyzeBtnText');
const analyzingSpinner = document.getElementById('analyzingSpinner');

const resultSection = document.getElementById('resultSection');
const resultContent = document.getElementById('resultContent');
const feedbackBar = document.getElementById('feedbackBar');

const feedbackModal = document.getElementById('feedbackModal');
const modalCorrectView = document.getElementById('modalCorrectView');
const modalWrongView = document.getElementById('modalWrongView');
const correctAnswerInput = document.getElementById('correctAnswerInput');

const settingsBtn = document.getElementById('settingsBtn');
const settingsModal = document.getElementById('settingsModal');

const toast = document.getElementById('toast');

// 全局状态
let currentImageFile = null;
let lastImageBase64 = null;
let lastQuestion = '';
let lastAiAnswer = '';

// 初始化
document.addEventListener('DOMContentLoaded', () => {
    fetchStats();
});

// ==========================================
// 图片上传与预览逻辑
// ==========================================

// 点击触发文件选择
imageInput.addEventListener('change', handleFileSelect);

// 拖拽事件
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
    }
});

// 移除图片
removeImgBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    clearImage();
});

function handleFileSelect(e) {
    if (e.target.files && e.target.files.length > 0) {
        handleFiles(e.target.files);
    }
}

function handleFiles(files) {
    const file = files[0];
    if (!file.type.startsWith('image/')) {
        showToast('请上传图片文件');
        return;
    }

    // 限制 10MB
    if (file.size > 10 * 1024 * 1024) {
        showToast('图片太大啦，请截小一点！');
        return;
    }

    currentImageFile = file;

    // 预览
    const reader = new FileReader();
    reader.onload = (e) => {
        previewImg.src = e.target.result;
        dropContent.style.display = 'none';
        previewWrapper.style.display = 'flex';
        resultSection.style.display = 'none'; // 新传图片隐藏上一次结果
    };
    reader.readAsDataURL(file);
}

function clearImage() {
    currentImageFile = null;
    imageInput.value = '';
    previewImg.src = '';
    dropContent.style.display = 'flex';
    previewWrapper.style.display = 'none';
}

// 快速输入
function setQuestion(text) {
    questionInput.value = text;
}

// ==========================================
// 分析逻辑 (调用后端)
// ==========================================

async function analyze() {
    const question = questionInput.value.trim();

    // 移除图片强制校验，允许纯文本提取
    // if (!currentImageFile) {
    //     showToast('请先上传聊天截图哦~');
    //     // 给上传区一个闪烁动画提示
    //     dropZone.animate([
    //         { borderColor: 'var(--error)' },
    //         { borderColor: '#cbd5e1' }
    //     ], { duration: 500 });
    //     return;
    // }

    if (!question) {
        showToast('请填写你想问什么~');
        questionInput.focus();
        return;
    }

    // UI 更新: 加载中
    analyzeBtn.disabled = true;
    analyzeBtnText.textContent = 'AI 思考中...';
    analyzingSpinner.style.display = 'block';
    resultSection.style.display = 'none';
    feedbackBar.style.display = 'none'; // 隐藏上一次的反馈

    const formData = new FormData();
    if (currentImageFile) {
        formData.append('image', currentImageFile);
    }
    formData.append('question', question);

    try {
        const response = await fetch('/api/analyze', {
            method: 'POST',
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || '请求失败，请稍后再试');
        }

        // 保存本次会话数据供反馈用
        lastImageBase64 = data.imageBase64;
        lastQuestion = data.question;
        lastAiAnswer = data.answer;

        // 渲染结果
        renderResult(data.answer);
        resultSection.style.display = 'block';

        // 平滑滚动到结果
        setTimeout(() => {
            resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            // 延迟显示反馈条
            feedbackBar.style.display = 'flex';
            feedbackBar.animate([
                { opacity: 0, transform: 'translateY(10px)' },
                { opacity: 1, transform: 'translateY(0)' }
            ], { duration: 300 });
        }, 100);

    } catch (error) {
        console.error(error);
        showToast(error.message);
    } finally {
        // 恢复按钮状态
        analyzeBtn.disabled = false;
        analyzeBtnText.textContent = '🔍 重新分析';
        analyzingSpinner.style.display = 'none';
    }
}

// ==========================================
// 再来一次逻辑
// ==========================================
function resetAll() {
    clearImage();
    questionInput.value = '';
    resultSection.style.display = 'none';
    feedbackBar.style.display = 'none';
    lastImageBase64 = null;
    lastQuestion = '';
    lastAiAnswer = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 简单 Markdown 解析 (粗略处理加粗和换行)
function renderResult(text) {
    let html = text
        .replace(/\n\n/g, '</p><p>')
        .replace(/\n/g, '<br>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

    if (!html.startsWith('<p>')) html = '<p>' + html + '</p>';
    resultContent.innerHTML = html;
}

function copyResult() {
    navigator.clipboard.writeText(lastAiAnswer).then(() => {
        showToast('已复制到剪贴板！');
    }).catch(err => {
        showToast('复制失败，请手动复制');
    });
}

// ==========================================
// 反馈逻辑 Modal
// ==========================================

function openFeedback(type) {
    feedbackModal.style.display = 'flex';
    if (type === 'correct') {
        modalCorrectView.style.display = 'block';
        modalWrongView.style.display = 'none';
    } else {
        modalCorrectView.style.display = 'none';
        modalWrongView.style.display = 'block';
        correctAnswerInput.value = '';
        setTimeout(() => correctAnswerInput.focus(), 100);
    }
}

function closeModal() {
    feedbackModal.style.display = 'none';
}

async function submitFeedback(type) {
    let correctAnswer = '';
    if (type === 'wrong') {
        correctAnswer = correctAnswerInput.value.trim();
        if (!correctAnswer) {
            showToast('请输入真实含义');
            return;
        }
    }

    try {
        const btn = document.querySelector(type === 'correct' ? '#modalCorrectView button' : '#modalWrongView button');
        const oldText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '提交中...';

        const response = await fetch('/api/feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type,
                imageBase64: lastImageBase64,
                question: lastQuestion,
                aiAnswer: lastAiAnswer,
                correctAnswer
            })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '提交失败');

        closeModal();
        showToast('感谢反馈已记录！');

        // 隐藏反馈区
        feedbackBar.style.display = 'none';

        // 更新统计
        fetchStats();

    } catch (err) {
        showToast(err.message);
    } finally {
        const btn = document.querySelector(type === 'correct' ? '#modalCorrectView button' : '#modalWrongView button');
        btn.disabled = false;
        btn.textContent = type === 'correct' ? '确认保存' : '提交纠错';
    }
}

// ==========================================
// 设置与统计
// ==========================================

settingsBtn.addEventListener('click', () => {
    settingsModal.style.display = 'flex';
});

function closeSettings() {
    settingsModal.style.display = 'none';
}

async function fetchStats() {
    try {
        const res = await fetch('/api/stats');
        if (res.ok) {
            const data = await res.json();
            document.getElementById('statCorrect').textContent = data.correctCases;
            document.getElementById('statError').textContent = data.errorCases;
            document.getElementById('statCorrect2').textContent = data.correctCases;
            document.getElementById('statError2').textContent = data.errorCases;
        }
    } catch (e) {
        console.warn('获取统计信息失败', e);
    }
}

// ==========================================
// 工具函数
// ==========================================

let toastTimeout;
function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');

    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
