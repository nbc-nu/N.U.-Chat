const HTTP_URL = 'https://chat-websocket-ntlm.onrender.com';
const WS_URL = 'wss://chat-websocket-ntlm.onrender.com';
let ws = null, meuUsuario = '', saiuManualmente = false;
let chatAtual = { nome: 'Geral', modo: 'grupo' };
let chats = { 'grupo:Geral': { nome: 'Geral', modo: 'grupo', msgs: [], naoLidas: 0 } };
let meuBot = null;

fetch(HTTP_URL, { mode: 'no-cors' })
  .then(() => { const el = document.getElementById('aviso-servidor'); if (el) el.textContent = 'Servidor pronto! ✅'; })
  .catch(() => {});

function salvarTudoLocal() {
  if (!meuUsuario) return;
  localStorage.setItem('nu_chat_dados_' + meuUsuario, JSON.stringify(chats));
  if (meuBot) localStorage.setItem('nu_service_bot_' + meuUsuario, JSON.stringify(meuBot));
  else localStorage.removeItem('nu_service_bot_' + meuUsuario);
}

function carregarTudoLocal(usuario) {
  const salvo = localStorage.getItem('nu_chat_dados_' + usuario);
  if (salvo) { try { chats = JSON.parse(salvo); } catch (e) {} }
  if (!chats['grupo:Geral']) chats['grupo:Geral'] = { nome: 'Geral', modo: 'grupo', msgs: [], naoLidas: 0 };
  const botSalvo = localStorage.getItem('nu_service_bot_' + usuario);
  meuBot = botSalvo ? JSON.parse(botSalvo) : null;
}

function processarMensagemRecebida(d, ehHistorico) {
  const nomeChat = d.modo === 'grupo' ? d.chat : (d.de === meuUsuario ? d.chat : d.de);
  const chave = d.modo + ':' + nomeChat;
  if (!chats[chave]) chats[chave] = { nome: nomeChat, modo: d.modo, msgs: [], naoLidas: 0 };

  if (d.id && chats[chave].msgs.some((m) => m.id === d.id)) return;

  chats[chave].msgs.push(d);
  if (chatAtual.modo + ':' + chatAtual.nome === chave) renderizarMensagens();
  else chats[chave].naoLidas++;

  if (!ehHistorico && meuBot && !d.isBot && ws && ws.readyState === 1) {
    const txtRecebido = d.texto.trim().toLowerCase();
    const regra = (meuBot.regras || []).find((r) => r.gatilho.toLowerCase() === txtRecebido);
    if (regra) {
      ws.send(JSON.stringify({
        tipo: 'mensagem',
        token: meuBot.token,
        modo: d.modo,
        para: d.modo === 'grupo' ? d.chat : d.de,
        texto: regra.resposta,
        botaoTexto: regra.btnTexto,
        botaoTipo: regra.btnTipo,
        botaoValor: regra.btnValor
      }));
    }
  }
}

function renderizarMensagens() {
  const box = document.getElementById('mensagens');
  box.innerHTML = '';
  const chave = chatAtual.modo + ':' + chatAtual.nome;
  const lista = chats[chave] ? chats[chave].msgs : [];

  lista.forEach((m, index) => {
    const souEu = m.de === meuUsuario && !m.isBot;
    const div = document.createElement('div');
    div.className = 'msg ' + (souEu ? 'eu' : 'outro');

    if (!souEu) {
      const autor = document.createElement('div');
      autor.className = 'autor';
      autor.innerHTML = m.de + (m.isBot ? ' <span class="selo-bot">BOT ✔</span>' : '');
      div.appendChild(autor);
    }

    const corpo = document.createElement('div');
    corpo.textContent = m.texto;
    div.appendChild(corpo);

    if (m.botaoTexto) {
      if (m.botaoTipo === 'abrir link') {
        const link = document.createElement('a');
        link.className = 'btn-acao';
        link.href = m.botaoValor;
        link.target = '_blank';
        link.textContent = '↗ ' + m.botaoTexto;
        div.appendChild(link);
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn-acao';
        btn.textContent = '↩ ' + m.botaoTexto;
        btn.onclick = () => enviarDireto(m.botaoValor);
        div.appendChild(btn);
      }
    }

    const rodape = document.createElement('div');
    rodape.className = 'hora';
    rodape.style.display = 'flex';
    rodape.style.justifyContent = 'space-between';
    rodape.style.alignItems = 'center';
    rodape.style.gap = '8px';

    const btnDel = document.createElement('span');
    btnDel.textContent = '🗑️';
    btnDel.title = 'Apagar';
    btnDel.style.cursor = 'pointer';
    btnDel.style.opacity = '0.5';
    btnDel.onclick = (ev) => {
      ev.stopPropagation();
      chats[chave].msgs.splice(index, 1);
      salvarTudoLocal();
      renderizarMensagens();
    };

    const spanHora = document.createElement('span');
    spanHora.textContent = m.hora;

    rodape.appendChild(btnDel);
    rodape.appendChild(spanHora);
    div.appendChild(rodape);

    box.appendChild(div);
  });

  box.scrollTop = box.scrollHeight;
}


function conectarWS() {
  if (saiuManualmente) return;
  const statusEl = document.getElementById('status-conexao');
  statusEl.textContent = 'Conectando...';
  statusEl.style.color = '#fde047';
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    statusEl.textContent = 'Conectado';
    statusEl.style.color = '#86efac';
    ws.send(JSON.stringify({ tipo: 'entrar', usuario: meuUsuario }));
    Object.values(chats).forEach((c) => {
      if (c.modo === 'grupo') ws.send(JSON.stringify({ tipo: 'entrar_grupo', grupo: c.nome }));
    });
  };

  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.tipo === 'token_criado') {
      meuBot = { nome: d.nomeBot, token: d.token, regras: [] };
      salvarTudoLocal();
      atualizarInterfaceConfig();
    }
    if (d.tipo === 'token_apagado_ok') {
      meuBot = null;
      salvarTudoLocal();
      atualizarInterfaceConfig();
    }
    if (d.tipo === 'reset_geral') {
      localStorage.removeItem('nu_chat_dados_' + meuUsuario);
      localStorage.removeItem('nu_chat_bot_' + meuUsuario);
      alert('Os dados desse servidor foram apagados!');
      desconectar();
      return;
    }
    if (d.tipo === 'nova_mensagem') {
      const nomeChat = d.modo === 'grupo' ? d.chat : (d.de === meuUsuario ? d.chat : d.de);
      const chave = d.modo + ':' + nomeChat;
      if (!chats[chave]) chats[chave] = { nome: nomeChat, modo: d.modo, msgs: [], naoLidas: 0 };
      chats[chave].msgs.push(d);
      if (chatAtual.modo + ':' + chatAtual.nome === chave) renderizarMensagens();
      else chats[chave].naoLidas++;
      salvarTudoLocal();
      renderizarLista();

      if (meuBot && !d.isBot && ws && ws.readyState === 1) {
        const txtRecebido = d.texto.trim().toLowerCase();
        const regra = (meuBot.regras || []).find((r) => r.gatilho.toLowerCase() === txtRecebido);
        if (regra) {
          ws.send(JSON.stringify({
            tipo: 'mensagem',
            token: meuBot.token,
            modo: d.modo,
            para: d.modo === 'grupo' ? d.chat : d.de,
            texto: regra.resposta,
            botaoTexto: regra.btnTexto,
            botaoTipo: regra.btnTipo,
            botaoValor: regra.btnValor
          }));
        }
      }
    }
  };

  ws.onclose = () => {
    if (saiuManualmente) return;
    statusEl.textContent = 'Reconectando...';
    statusEl.style.color = '#fca5a5';
    setTimeout(conectarWS, 2000);
  };
}
function entrar() {
  const nome = document.getElementById('input-usuario').value.trim();
  if (!nome) return alert('Digite o seu Nome ou Numero');
  meuUsuario = nome;
  saiuManualmente = false;
  chatAtual = { nome: 'Geral', modo: 'grupo' };
  chats = { 'grupo:Geral': { nome: 'Geral', modo: 'grupo', msgs: [], naoLidas: 0 } };
  carregarTudoLocal(meuUsuario);
  document.getElementById('tela-login').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('meu-perfil').textContent = '👤 ' + meuUsuario;
  selecionarChat('Geral', 'grupo');
  conectarWS();
}

function desconectar() {
  salvarTudoLocal();
  saiuManualmente = true;
  if (ws) { try { ws.close(); } catch (e) {} ws = null; }
  meuUsuario = '';
  document.getElementById('app').style.display = 'none';
  document.getElementById('tela-login').style.display = 'block';
  document.getElementById('input-usuario').value = '';
}

function abrirConfig() {
  document.getElementById('modal-config').style.display = 'flex';
  atualizarInterfaceConfig();
}

function fecharConfig() {
  document.getElementById('modal-config').style.display = 'none';
}

function atualizarInterfaceConfig() {
  if (meuBot) {
    document.getElementById('area-sem-bot').style.display = 'none';
    document.getElementById('area-com-bot').style.display = 'block';
    document.getElementById('lbl-bot-nome').textContent = meuBot.nome;
    document.getElementById('lbl-bot-token').textContent = 'Token: ' + meuBot.token;
    const listaEl = document.getElementById('lista-regras-bot');
    listaEl.innerHTML = '';
    (meuBot.regras || []).forEach((r, idx) => {
      const div = document.createElement('div');
      div.className = 'regra-item';
      div.innerHTML = '<span><b>' + r.gatilho + '</b> → ' + r.resposta + '</span>' +
        '<button onclick="removerRegra(' + idx + ')" style="color:#ef4444;border:none;background:none;font-weight:bold;cursor:pointer;">✖</button>';
      listaEl.appendChild(div);
    });
  } else {
    document.getElementById('area-sem-bot').style.display = 'block';
    document.getElementById('area-com-bot').style.display = 'none';
  }
}

function criarMeuBot() {
  const nome = document.getElementById('novo-bot-nome').value.trim();
  if (!nome) return alert('Digite um nome para o Bot!');
  if (!ws || ws.readyState !== 1) return alert('Conecte-se primeiro!');
  ws.send(JSON.stringify({ tipo: 'criar_token_app', nomeBot: nome }));
  document.getElementById('novo-bot-nome').value = '';
}

function apagarMeuBot() {
  if (!meuBot) return;
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ tipo: 'apagar_token_app', token: meuBot.token }));
  meuBot = null;
  salvarTudoLocal();
  atualizarInterfaceConfig();
}

function enviarPeloBotManual() {
  if (!meuBot || !ws || ws.readyState !== 1) return;
  const texto = document.getElementById('bot-msg-texto').value.trim();
  if (!texto) return alert('Digite o texto da mensagem do bot!');
  ws.send(JSON.stringify({
    tipo: 'mensagem',
    token: meuBot.token,
    modo: chatAtual.modo,
    para: chatAtual.nome,
    texto: texto,
    botaoTexto: document.getElementById('bot-btn-texto').value.trim(),
    botaoTipo: document.getElementById('bot-btn-tipo').value,
    botaoValor: document.getElementById('bot-btn-valor').value.trim()
  }));
  document.getElementById('bot-msg-texto').value = '';
  document.getElementById('bot-btn-texto').value = '';
  document.getElementById('bot-btn-valor').value = '';
  fecharConfig();
}

function adicionarRegraBot() {
  if (!meuBot) return;
  const gatilho = document.getElementById('auto-gatilho').value.trim();
  const resposta = document.getElementById('auto-resposta').value.trim();
  if (!gatilho || !resposta) return alert('Digite algo');
  if (!meuBot.regras) meuBot.regras = [];
  meuBot.regras.push({
    gatilho: gatilho,
    resposta: resposta,
    btnTexto: document.getElementById('auto-btn-texto').value.trim(),
    btnTipo: document.getElementById('auto-btn-tipo').value,
    btnValor: document.getElementById('auto-btn-valor').value.trim()
  });
  document.getElementById('auto-gatilho').value = '';
  document.getElementById('auto-resposta').value = '';
  document.getElementById('auto-btn-texto').value = '';
  document.getElementById('auto-btn-valor').value = '';
  salvarTudoLocal();
  atualizarInterfaceConfig();
}

function removerRegra(idx) {
  if (!meuBot) return;
  meuBot.regras.splice(idx, 1);
  salvarTudoLocal();
  atualizarInterfaceConfig();
}

function limparHistoricoConta() {
  chats = { 'grupo:Geral': { nome: 'Geral', modo: 'grupo', msgs: [], naoLidas: 0 } };
  salvarTudoLocal();
  selecionarChat('Geral', 'grupo');
  fecharConfig();
}

function abrirOuCriarChat() {
  const modo = document.getElementById('tipo-novo').value;
  const nome = document.getElementById('nome-novo').value.trim();
  if (!nome) return;
  const chave = modo + ':' + nome;
  if (!chats[chave]) {
    chats[chave] = { nome, modo, msgs: [], naoLidas: 0 };
    if (modo === 'grupo' && ws && ws.readyState === 1) ws.send(JSON.stringify({ tipo: 'entrar_grupo', grupo: nome }));
    salvarTudoLocal();
  }
  document.getElementById('nome-novo').value = '';
  selecionarChat(nome, modo);
}

function apagarChatAtual() {
  const chave = chatAtual.modo + ':' + chatAtual.nome;
  if (chave === 'grupo:Geral') return;
  if (chatAtual.modo === 'grupo' && ws && ws.readyState === 1) ws.send(JSON.stringify({ tipo: 'sair_grupo', grupo: chatAtual.nome }));
  delete chats[chave];
  salvarTudoLocal();
  selecionarChat('Geral', 'grupo');
}

function selecionarChat(nome, modo) {
  chatAtual = { nome, modo };
  const chave = modo + ':' + nome;
  if (chats[chave]) { chats[chave].naoLidas = 0; salvarTudoLocal(); }
  document.getElementById('titulo-chat').textContent = (modo === 'grupo' ? '👥 ' : '👤 ') + nome;
  document.getElementById('subtitulo-chat').textContent = modo;
  document.getElementById('btn-apagar-chat').style.display = (chave === 'grupo:Geral') ? 'none' : 'inline-block';
  renderizarLista();
  renderizarMensagens();
}

function renderizarLista() {
  const listaEl = document.getElementById('lista-chats');
  listaEl.innerHTML = '';
  Object.values(chats).forEach((c) => {
    const div = document.createElement('div');
    div.className = 'chat-item' + (c.nome === chatAtual.nome && c.modo === chatAtual.modo ? ' ativo' : '');
    div.onclick = () => selecionarChat(c.nome, c.modo);
    div.innerHTML = '<span>' + (c.modo === 'grupo' ? '👥 ' : '👤 ') + c.nome + '</span>' +
      (c.naoLidas > 0 ? '<span class="badge">' + c.naoLidas + '</span>' : '');
    listaEl.appendChild(div);
  });
}

function renderizarMensagens() {
  const box = document.getElementById('mensagens');
  box.innerHTML = '';
  const chave = chatAtual.modo + ':' + chatAtual.nome;
  const lista = chats[chave] ? chats[chave].msgs : [];
  lista.forEach((m) => {
    const souEu = m.de === meuUsuario && !m.isBot;
    const div = document.createElement('div');
    div.className = 'msg ' + (souEu ? 'eu' : 'outro');
    let timer = null;
    div.onpointerdown = () => {
      timer = setTimeout(() => {
        if (confirm('Apagar esta mensagem?')) {
          chats[chave].msgs = chats[chave].msgs.filter((item) => item !== m);
          salvarTudoLocal();
          renderizarMensagens();
        }
      }, 500);
    };
    div.onpointerup = div.onpointerleave = () => clearTimeout(timer);
    div.oncontextmenu = (ev) => {
      ev.preventDefault();
      if (confirm('Apagar esta mensagem?')) {
        chats[chave].msgs = chats[chave].msgs.filter((item) => item !== m);
        salvarTudoLocal();
        renderizarMensagens();
      }
    };

    if (!souEu) {
      const autor = document.createElement('div');
      autor.className = 'autor';
      autor.innerHTML = m.de + (m.isBot ? ' <span class="selo-bot">BOT ✔</span>' : '');
      div.appendChild(autor);
    }
    const corpo = document.createElement('div');
    corpo.textContent = m.texto;
    div.appendChild(corpo);
    if (m.botaoTexto) {
      if (m.botaoTipo === 'abrir link') {
        const link = document.createElement('a');
        link.className = 'btn-acao';
        link.href = m.botaoValor;
        link.target = '_blank';
        link.textContent = '↗ ' + m.botaoTexto;
        div.appendChild(link);
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn-acao';
        btn.textContent = '↩ ' + m.botaoTexto;
        btn.onclick = () => enviarDireto(m.botaoValor);
        div.appendChild(btn);
      }
    }
    const hora = document.createElement('div');
    hora.className = 'hora';
    hora.textContent = m.hora;
    div.appendChild(hora);
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

function enviarDireto(texto) {
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ tipo: 'mensagem', modo: chatAtual.modo, para: chatAtual.nome, texto: texto }));
}

function enviar() {
  const input = document.getElementById('texto-msg');
  const texto = input.value.trim();
  if (!texto || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ tipo: 'mensagem', modo: chatAtual.modo, para: chatAtual.nome, texto: texto }));
  input.value = '';
}
