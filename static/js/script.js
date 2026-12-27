// Same functional JavaScript (English)
const messagesEl = document.getElementById('messages');
const emptyState = document.getElementById('emptyState');
const form = document.getElementById('chatForm');
const input = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const pdfInput = document.getElementById('pdfInput');
const uploadBtn = document.getElementById('uploadBtn');
const docName = document.getElementById('docName');
const docMeta = document.getElementById('docMeta');
const suggestions = document.getElementById('suggestions');
const suggestionChips = document.getElementById('suggestionChips');

const OS_NOTES_CHIPS = [
  'What is a Process?',
  'What is a Microkernel system?',
  'What are the advantages of Threads?',
  'What is stored in PCB?'
];

function activateChat(filename){
  input.disabled = false;
  sendBtn.disabled = false;
  input.placeholder = 'Ask anything about your document...';
  docName.textContent = filename || 'Document Loaded';
  docMeta.textContent = 'Ready';
  
  suggestionChips.innerHTML = '';
  const chips = (filename || '').toLowerCase().includes('os_notes') ? OS_NOTES_CHIPS : 
                ['Give me a summary of this document', 'What topics are covered?'];
  
  chips.forEach(q => {
    const btn = document.createElement('button');
    btn.className = 'chip';
    btn.textContent = q;
    btn.addEventListener('click', () => sendQuery(q));
    suggestionChips.appendChild(btn);
  });
  suggestions.style.display = 'block';
}

uploadBtn.addEventListener('click', () => pdfInput.click());

pdfInput.addEventListener('change', async () => {
  const file = pdfInput.files[0];
  if (!file) return;
  
  uploadBtn.textContent = 'Processing...';
  uploadBtn.disabled = true;

  const formData = new FormData();
  formData.append('pdf', file);

  try {
    const res = await fetch('/upload', { method: 'POST', body: formData });
    const data = await res.json();
    
    if (data.error) {
      alert(data.error);
    } else {
      docName.textContent = data.filename;
      docMeta.textContent = `${data.pages} pages • ${data.chunks} chunks`;
      activateChat(data.filename);
      input.focus();
    }
  } catch (err) {
    alert('Upload failed. Please try again.');
  } finally {
    uploadBtn.textContent = 'Upload PDF';
    uploadBtn.disabled = false;
    pdfInput.value = '';
  }
});

function addMessage(text, sender){
  if(emptyState) emptyState.remove();
  const wrap = document.createElement('div');
  wrap.className = `msg ${sender}`;
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = sender === 'user' ? 'YOU' : 'NOTES AI';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  wrap.appendChild(label);
  wrap.appendChild(bubble);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addTyping(){
  const wrap = document.createElement('div');
  wrap.className = 'msg bot';
  wrap.id = 'typingMsg';
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = 'NOTES AI';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML = '●●●';
  wrap.appendChild(label);
  wrap.appendChild(bubble);
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function sendQuery(query){
  addMessage(query, 'user');
  input.value = '';
  sendBtn.disabled = true;
  addTyping();

  try{
    const res = await fetch('/chat', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({message: query})
    });
    const data = await res.json();
    document.getElementById('typingMsg')?.remove();
    addMessage(data.answer || data.error || 'No response received.', 'bot');
  } catch(err){
    document.getElementById('typingMsg')?.remove();
    addMessage('Connection error. Please check if the backend is running.', 'bot');
  } finally {
    sendBtn.disabled = false;
    input.focus();
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if(!q) return;
  sendQuery(q);
});