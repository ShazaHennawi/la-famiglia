(function () {
  'use strict';

  var PLATES = [
    { id: 'carbonara', name: 'Carbonara', shortName: 'Carbonara', src: 'assets/plates-transparent/carbonara.png' },
    { id: 'pesto', name: 'Pesto', shortName: 'Pesto', src: 'assets/plates-transparent/pesto.png' },
    { id: 'ragu', name: 'Tagliatelle al Ragù', shortName: 'Ragù', src: 'assets/plates-transparent/ragu.png' },
    { id: 'ravioli', name: 'Ravioli al Burro e Salvia', shortName: 'Ravioli', src: 'assets/plates-transparent/ravioli.png' },
    { id: 'cacio', name: 'Cacio e Pepe', shortName: 'Cacio e Pepe', src: 'assets/plates-transparent/cacio-e-pepe.png' }
  ];

  var WIN_LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];

  var POSITION_NAMES = [
    'top-left square', 'top-center square', 'top-right square',
    'middle-left square', 'center square', 'middle-right square',
    'bottom-left square', 'bottom-center square', 'bottom-right square'
  ];

  var GRANDPA_DIALOGUE = [
    'Choose wisely.',
    'I saw that move.',
    'Interesting. Wrong, but interesting.',
    'Your Nonna plays better.',
    'The center has good table manners.'
  ];

  // Change these weights to tune the prototype prize distribution.
  var prizeWeights = {
    freePasta: 15,
    freeWine: 25,
    tenPercent: 60
  };

  var CONFIG = {
    prizeWeights: prizeWeights,
    prizeExpiryDays: 7,
    grandpaWeakMoveChance: .2,
    grandpaThinkMin: 430,
    grandpaThinkMax: 680
  };

  if (window.PASTA_TRIS_CONFIG) {
    Object.keys(window.PASTA_TRIS_CONFIG).forEach(function (key) {
      CONFIG[key] = window.PASTA_TRIS_CONFIG[key];
    });
  }

  var state = {
    selectedPlayerPlate: null,
    selectedGrandpaPlate: null,
    board: Array(9).fill(null),
    currentTurn: 'player',
    gameStatus: 'idle',
    winner: null,
    winningCells: [],
    prize: null,
    soundEnabled: false
  };

  var isOpen = false;
  var grandpaDialogue = 'Choose wisely.';
  var grandpaTimer = 0;
  var soundBank = null;

  function plateById(id) {
    return PLATES.find(function (plate) { return plate.id === id; }) || null;
  }

  function randomFrom(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, function (character) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character];
    });
  }

  function track(eventName, details) {
    var payload = details || {};
    window.dispatchEvent(new CustomEvent('pasta-tris:' + eventName, { detail: payload }));
    if (typeof window.pastaTrisAnalytics === 'function') {
      window.pastaTrisAnalytics(eventName, payload);
    }
  }

  function initSounds() {
    if (soundBank) return;
    soundBank = {
      clinks: [1, 2, 3, 4, 5].map(function (number) {
        var audio = new Audio('assets/utensil_hover_click_' + number + '.wav');
        audio.preload = 'none';
        audio.volume = .16;
        return audio;
      })
    };
  }

  function playSound(kind) {
    if (!state.soundEnabled) return;
    initSounds();
    if (kind === 'clink') {
      var audio = randomFrom(soundBank.clinks);
      audio.currentTime = 0;
      var playback = audio.play();
      if (playback && playback.catch) playback.catch(function () {});
    }
  }

  function ensureStylesheet() {
    if (document.getElementById('pasta-tris-stylesheet')) return;
    var stylesheet = document.createElement('link');
    stylesheet.id = 'pasta-tris-stylesheet';
    stylesheet.rel = 'stylesheet';
    stylesheet.href = 'assets/pasta-tris.css';
    document.body.appendChild(stylesheet);
  }

  function mount() {
    ensureStylesheet();
    var existing = document.getElementById('pasta-tris');
    if (existing) {
      var leftoverGoodbye = document.getElementById('goodbye');
      if (leftoverGoodbye) leftoverGoodbye.remove();
      if (!existing.__pastaTrisLive) {
        existing.__pastaTrisLive = true;
        render();
      }
      return true;
    }
    var goodbye = document.getElementById('goodbye');
    if (!goodbye || !goodbye.parentNode) return false;

    var section = document.createElement('section');
    section.id = 'pasta-tris';
    section.className = 'pasta-tris';
    section.setAttribute('aria-labelledby', 'pasta-tris-title');
    section.innerHTML =
      '<div class="pt-shell">' +
        '<header class="pt-intro">' +
          '<p class="pt-kicker">A little after-dinner rivalry</p>' +
          '<h2 id="pasta-tris-title">Beat Grandpa. Win a pasta prize.</h2>' +
          '<p class="pt-intro-copy">Play a quick round of Pasta Tris. Get three pasta plates in a row and unlock a chance to win a free pasta, a glass of house wine or soft drink, or Grandpa’s legendary serenade.</p>' +
          '<button class="pt-primary" type="button" data-pt-action="toggle-game" aria-expanded="false" aria-controls="pasta-tris-panel">Play for a prize</button>' +
        '</header>' +
        '<div class="pt-panel" id="pasta-tris-panel" aria-hidden="true">' +
          '<div class="pt-panel-inner">' +
            '<div class="pt-game-paper">' +
              '<div class="pt-toolbar"><button class="pt-sound" type="button" data-pt-action="toggle-sound" aria-pressed="false">Sound off · ♫</button></div>' +
              '<div class="pt-selector"><h3>Choose your champion</h3><div class="pt-plate-list" data-pt-plate-list></div><p class="pt-choice-note" data-pt-choice-note>Select a plate. Grandpa is pretending not to watch.</p></div>' +
              '<div class="pt-arena">' +
                '<aside class="pt-grandpa" data-pt-grandpa><p class="pt-dialogue" data-pt-dialogue>Choose wisely.</p><img class="pt-grandpa-portrait" src="assets/hero-kit/2.png" alt="Grandpa, your very serious Pasta Tris opponent" loading="lazy"></aside>' +
                '<div class="pt-board-column">' +
                  '<div class="pt-identities" data-pt-identities></div>' +
                  '<div class="pt-board-wrap"><div class="pt-board" role="grid" aria-label="Pasta Tris board" data-pt-board></div><div class="pt-sauce-line" data-pt-sauce aria-hidden="true"></div></div>' +
                  '<p class="pt-status" data-pt-status>Choose a plate to begin.</p>' +
                '</div>' +
              '</div>' +
              '<div class="pt-result" data-pt-result></div>' +
              '<div class="pt-live" data-pt-live aria-live="polite" aria-atomic="true" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0"></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<footer class="pt-restaurant-footer" aria-label="Restaurant contact information"><strong>La Famiglia</strong><span>Via delle Tagliatelle, 12</span><a href="tel:+390655501968">+39 06 555 01968</a><span>Tue–Sun · 12:00–22:00</span></footer>' +
      '</div>';

    goodbye.parentNode.insertBefore(section, goodbye);
    goodbye.remove();
    section.__pastaTrisLive = true;
    render();
    return true;
  }

  function announce(message) {
    var live = document.querySelector('[data-pt-live]');
    if (!live) return;
    live.textContent = '';
    setTimeout(function () { live.textContent = message; }, 20);
  }

  function render() {
    var section = document.getElementById('pasta-tris');
    if (!section) return;
    section.classList.toggle('is-open', isOpen);

    var toggle = section.querySelector('[data-pt-action="toggle-game"]');
    var panel = section.querySelector('#pasta-tris-panel');
    if (toggle) {
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      toggle.textContent = isOpen ? 'Close Pasta Tris' : 'Play for a prize';
    }
    if (panel) {
      panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
      panel.inert = !isOpen;
    }

    renderSelector(section);
    renderBoard(section);
    renderGrandpa(section);
    renderResult(section);

    var soundButton = section.querySelector('[data-pt-action="toggle-sound"]');
    if (soundButton) {
      soundButton.setAttribute('aria-pressed', state.soundEnabled ? 'true' : 'false');
      soundButton.textContent = state.soundEnabled ? 'Sound on · ♫' : 'Sound off · ♫';
    }
  }

  function renderSelector(section) {
    var list = section.querySelector('[data-pt-plate-list]');
    var note = section.querySelector('[data-pt-choice-note]');
    if (!list || !note) return;
    var selectionAllowed = state.gameStatus === 'selecting' ||
      (state.gameStatus === 'playing' && state.board.every(function (cell) { return !cell; }));

    list.innerHTML = PLATES.map(function (plate) {
      var selected = state.selectedPlayerPlate === plate.id;
      return '<button type="button" class="pt-plate-choice' + (selected ? ' is-selected' : '') + '" data-pt-action="select-plate" data-plate-id="' + plate.id + '" aria-pressed="' + (selected ? 'true' : 'false') + '"' + (selectionAllowed ? '' : ' disabled') + '>' +
        '<img src="' + plate.src + '" alt="" loading="lazy">' +
        '<span>' + escapeHtml(plate.name) + '</span>' +
        (selected ? '<b class="pt-your-plate">Your plate</b>' : '') +
      '</button>';
    }).join('');

    if (state.selectedGrandpaPlate) {
      note.textContent = 'Grandpa chose ' + plateById(state.selectedGrandpaPlate).shortName + '. Bold choice.';
    } else {
      note.textContent = 'Select a plate. Grandpa is pretending not to watch.';
    }
  }

  function renderBoard(section) {
    var board = section.querySelector('[data-pt-board]');
    var identities = section.querySelector('[data-pt-identities]');
    var status = section.querySelector('[data-pt-status]');
    var sauce = section.querySelector('[data-pt-sauce]');
    if (!board || !identities || !status || !sauce) return;

    var boardLocked = state.gameStatus !== 'playing' || state.currentTurn !== 'player';
    board.classList.toggle('has-winner', state.winningCells.length > 0);
    board.innerHTML = state.board.map(function (cell, index) {
      var row = Math.floor(index / 3) + 1;
      var column = index % 3 + 1;
      var winning = state.winningCells.indexOf(index) !== -1;
      var classNames = ['pt-cell'];
      if (cell) classNames.push('is-occupied', cell.owner === 'player' ? 'is-player' : 'is-grandpa');
      if (winning) classNames.push('is-winning');
      var label = cell
        ? plateById(cell.plate).name + ' placed by ' + (cell.owner === 'player' ? 'you' : 'Grandpa') + ', row ' + row + ', column ' + column
        : 'Empty square, row ' + row + ', column ' + column;
      return '<button type="button" role="gridcell" class="' + classNames.join(' ') + '" data-pt-action="place" data-index="' + index + '" aria-label="' + escapeHtml(label) + '"' + (boardLocked || cell ? ' disabled' : '') + '>' +
        (cell ? '<img src="' + plateById(cell.plate).src + '" alt="">' : '') +
      '</button>';
    }).join('');
    board.appendChild(sauce);

    if (state.selectedPlayerPlate && state.selectedGrandpaPlate) {
      var playerPlate = plateById(state.selectedPlayerPlate);
      var grandpaPlate = plateById(state.selectedGrandpaPlate);
      identities.innerHTML =
        '<span class="pt-identity"><img src="' + playerPlate.src + '" alt="">You · ' + escapeHtml(playerPlate.shortName) + '</span>' +
        '<span class="pt-identity"><img src="' + grandpaPlate.src + '" alt="">Grandpa · ' + escapeHtml(grandpaPlate.shortName) + '</span>';
    } else {
      identities.innerHTML = '';
    }

    var statusMessages = {
      idle: 'Open the drawer to play.',
      selecting: 'Choose a plate to begin.',
      playing: state.currentTurn === 'player' ? 'Your move. Place a plate.' : 'Grandpa is watching.',
      'grandpa-thinking': 'Grandpa is thinking…',
      'player-won': 'Three in a row. You won.',
      'grandpa-won': 'Grandpa has done this before.',
      draw: 'The kitchen declares a draw.',
      'prize-reveal': 'Your prize ticket is ready.'
    };
    status.textContent = statusMessages[state.gameStatus] || '';

    sauce.className = 'pt-sauce-line';
    if (state.winningCells.length) {
      var lineIndex = WIN_LINES.findIndex(function (line) {
        return line.every(function (cell, index) { return cell === state.winningCells[index]; });
      });
      sauce.classList.add('is-visible', 'win-' + lineIndex);
    }
  }

  function renderGrandpa(section) {
    var grandpa = section.querySelector('[data-pt-grandpa]');
    var dialogue = section.querySelector('[data-pt-dialogue]');
    if (!grandpa || !dialogue) return;
    grandpa.classList.toggle('is-thinking', state.gameStatus === 'grandpa-thinking');
    grandpa.classList.toggle('is-winning', state.gameStatus === 'grandpa-won');
    grandpa.classList.toggle('is-losing', state.gameStatus === 'player-won');
    dialogue.textContent = grandpaDialogue;
  }

  function renderResult(section) {
    var result = section.querySelector('[data-pt-result]');
    if (!result) return;
    if (state.gameStatus === 'player-won') {
      result.innerHTML = ticketHtml('You beat Grandpa.', 'He will deny this happened.', 'Reveal my prize', 'reveal-prize');
    } else if (state.gameStatus === 'grandpa-won') {
      result.innerHTML = ticketHtml('Grandpa wins again.', 'Suspiciously quickly.', 'Demand a rematch', 'rematch');
    } else if (state.gameStatus === 'draw') {
      result.innerHTML = ticketHtml('Nobody wins.', 'Nonna keeps the pasta.', 'Settle this properly', 'rematch');
    } else if (state.gameStatus === 'prize-reveal' && state.prize) {
      result.innerHTML = prizeHtml(state.prize);
    } else {
      result.innerHTML = '';
    }
  }

  function ticketHtml(headline, message, buttonLabel, action) {
    return '<article class="pt-ticket"><h3>' + escapeHtml(headline) + '</h3><p>' + escapeHtml(message) + '</p><button class="pt-ticket-button" type="button" data-pt-action="' + action + '">' + escapeHtml(buttonLabel) + '</button></article>';
  }

  function prizeHtml(prize) {
    var coupon = prize.coupon
      ? '<div class="pt-coupon"><small>Coupon code</small><code>' + prize.coupon.code + '</code><small>Valid through ' + prize.coupon.expiry + '.</small><small>Show this code to the family before ordering.</small></div>'
      : '';
    var printButton = prize.coupon
      ? '<button class="pt-ticket-button pt-print-button" type="button" data-pt-action="print-prize">Print gift card</button>'
      : '';
    return '<article class="pt-ticket pt-prize-ticket"><h3>Your kitchen ticket</h3><strong class="pt-prize-name">' + escapeHtml(prize.name) + '</strong><p>' + escapeHtml(prize.message) + '</p>' + coupon + '<div class="pt-prize-actions">' + printButton + '<button class="pt-ticket-button" type="button" data-pt-action="rematch">Play again for pride</button></div></article>';
  }

  function openGame() {
    isOpen = !isOpen;
    if (isOpen && state.gameStatus === 'idle') state.gameStatus = 'selecting';
    render();
    if (isOpen) {
      track('game-opened');
      setTimeout(function () {
        var target = document.querySelector('.pt-plate-choice:not(:disabled), .pt-cell:not(:disabled)');
        if (target) target.focus();
      }, 520);
    }
  }

  function selectPlate(id) {
    if (!plateById(id)) return;
    if (state.board.some(function (cell) { return !!cell; })) return;
    state.selectedPlayerPlate = id;
    state.selectedGrandpaPlate = randomFrom(PLATES.filter(function (plate) { return plate.id !== id; })).id;
    state.board = Array(9).fill(null);
    state.currentTurn = 'player';
    state.gameStatus = 'playing';
    state.winner = null;
    state.winningCells = [];
    state.prize = null;
    grandpaDialogue = 'I saw your plate. I remain calm.';
    render();
    announce('You chose ' + plateById(id).name + '. Grandpa chose ' + plateById(state.selectedGrandpaPlate).name + '. You play first.');
    playSound('clink');
    track('plate-selected', { plate: id, grandpaPlate: state.selectedGrandpaPlate });
    track('game-started');
  }

  function placePlayer(index) {
    if (state.gameStatus !== 'playing' || state.currentTurn !== 'player' || state.board[index]) return;
    state.board[index] = { owner: 'player', plate: state.selectedPlayerPlate };
    playSound('clink');
    announce('You placed ' + plateById(state.selectedPlayerPlate).name + ' in the ' + POSITION_NAMES[index] + '.');
    if (finishIfNeeded('player')) return;
    state.currentTurn = 'grandpa';
    state.gameStatus = 'grandpa-thinking';
    grandpaDialogue = randomFrom(GRANDPA_DIALOGUE);
    render();
    clearTimeout(grandpaTimer);
    grandpaTimer = setTimeout(placeGrandpa, CONFIG.grandpaThinkMin + Math.random() * (CONFIG.grandpaThinkMax - CONFIG.grandpaThinkMin));
  }

  function placeGrandpa() {
    if (state.gameStatus !== 'grandpa-thinking') return;
    var index = chooseGrandpaMove();
    if (index < 0) return;
    state.board[index] = { owner: 'grandpa', plate: state.selectedGrandpaPlate };
    playSound('clink');
    announce('Grandpa placed ' + plateById(state.selectedGrandpaPlate).name + ' in the ' + POSITION_NAMES[index] + '.');
    if (finishIfNeeded('grandpa')) return;
    state.currentTurn = 'player';
    state.gameStatus = 'playing';
    grandpaDialogue = randomFrom(GRANDPA_DIALOGUE);
    render();
  }

  function chooseGrandpaMove() {
    var empty = state.board.map(function (cell, index) { return cell ? -1 : index; }).filter(function (index) { return index >= 0; });
    if (!empty.length) return -1;
    if (Math.random() < CONFIG.grandpaWeakMoveChance) return randomFrom(empty);
    var winning = tacticalMove('grandpa');
    if (winning >= 0) return winning;
    var block = tacticalMove('player');
    if (block >= 0) return block;
    if (!state.board[4]) return 4;
    var corners = [0, 2, 6, 8].filter(function (index) { return !state.board[index]; });
    if (corners.length) return randomFrom(corners);
    var edges = [1, 3, 5, 7].filter(function (index) { return !state.board[index]; });
    return edges.length ? randomFrom(edges) : randomFrom(empty);
  }

  function tacticalMove(owner) {
    for (var index = 0; index < 9; index += 1) {
      if (state.board[index]) continue;
      state.board[index] = { owner: owner, plate: null };
      var wins = !!winningLine(owner);
      state.board[index] = null;
      if (wins) return index;
    }
    return -1;
  }

  function winningLine(owner) {
    return WIN_LINES.find(function (line) {
      return line.every(function (index) { return state.board[index] && state.board[index].owner === owner; });
    }) || null;
  }

  function finishIfNeeded(owner) {
    var line = winningLine(owner);
    if (line) {
      state.winner = owner;
      state.winningCells = line.slice();
      state.gameStatus = owner === 'player' ? 'player-won' : 'grandpa-won';
      grandpaDialogue = owner === 'player' ? 'We never speak of this game again.' : 'Your Nonna plays better.';
      render();
      createParticles('basil');
      announce(owner === 'player' ? 'You won with three plates in a row.' : 'Grandpa won with three plates in a row.');
      track(owner === 'player' ? 'player-won' : 'grandpa-won');
      return true;
    }
    if (state.board.every(function (cell) { return !!cell; })) {
      state.winner = null;
      state.winningCells = [];
      state.gameStatus = 'draw';
      grandpaDialogue = 'An acceptable stalemate.';
      render();
      announce('The round is a draw. Nobody wins.');
      track('draw');
      return true;
    }
    return false;
  }

  function restartRound() {
    clearTimeout(grandpaTimer);
    state.board = Array(9).fill(null);
    state.currentTurn = 'player';
    state.gameStatus = state.selectedPlayerPlate ? 'playing' : 'selecting';
    state.winner = null;
    state.winningCells = [];
    state.prize = null;
    grandpaDialogue = 'Again? Very well.';
    render();
    announce('A new Pasta Tris round has started. You play first.');
    track('rematch-clicked');
  }

  function weightedPrize(weights) {
    var entries = Object.keys(weights).map(function (id) { return { id: id, weight: Number(weights[id]) || 0 }; });
    var total = entries.reduce(function (sum, entry) { return sum + entry.weight; }, 0);
    var roll = Math.random() * total;
    for (var index = 0; index < entries.length; index += 1) {
      roll -= entries[index].weight;
      if (roll <= 0) return entries[index].id;
    }
    return entries[entries.length - 1].id;
  }

  function generateCoupon() {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var suffix = '';
    for (var index = 0; index < 4; index += 1) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    var expiry = new Date(Date.now() + CONFIG.prizeExpiryDays * 86400000);
    return {
      code: 'PASTA-TRIS-' + suffix,
      expiry: expiry.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    };
  }

  function revealPrize() {
    var id = weightedPrize(CONFIG.prizeWeights);
    var definitions = {
      freePasta: { name: 'Free pasta', message: 'Dinner is on the family.', valuable: true },
      freeWine: { name: 'Free wine', message: 'A glass of house wine is on the family.', valuable: true },
      tenPercent: { name: '10% off coupon', message: 'Grandpa has approved a smaller bill.', valuable: true }
    };
    var prize = Object.assign({ id: id, limited: false }, definitions[id]);
    if (prize.valuable) {
      // PRODUCTION NOTE: validate rewards and coupon redemption through a backend/database.
      // Client-side codes and localStorage limits are prototype conveniences, not fraud protection.
      prize.coupon = generateCoupon();
      track('coupon-generated', { prize: id });
    }
    state.prize = prize;
    state.gameStatus = 'prize-reveal';
    grandpaDialogue = 'A prize for you. I was feeling generous.';
    render();
    announce('Prize revealed: ' + prize.name + '. ' + prize.message);
    track('prize-revealed', { prize: id, valuable: !!prize.valuable, limited: prize.limited });
  }

  function createParticles(kind) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var section = document.getElementById('pasta-tris');
    if (!section) return;
    var count = kind === 'parmesan' ? 26 : 16;
    for (var index = 0; index < count; index += 1) {
      var particle = document.createElement('i');
      particle.className = 'pt-particle' + (kind === 'parmesan' ? ' pt-parmesan' : '');
      particle.style.setProperty('--x', (8 + Math.random() * 84).toFixed(1) + '%');
      particle.style.setProperty('--size', (5 + Math.random() * 9).toFixed(0) + 'px');
      particle.style.setProperty('--drift', (-65 + Math.random() * 130).toFixed(0) + 'px');
      particle.style.setProperty('--fall', (75 + Math.random() * 120).toFixed(0) + 'px');
      particle.style.setProperty('--spin', (-180 + Math.random() * 360).toFixed(0) + 'deg');
      particle.style.setProperty('--particle-color', kind === 'parmesan' ? '#fff1b5' : (Math.random() > .5 ? '#66744d' : '#7f8a5c'));
      section.appendChild(particle);
      setTimeout((function (node) { return function () { node.remove(); }; })(particle), 1300);
    }
  }

  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest ? event.target.closest('[data-pt-action]') : null;
    if (!target || !target.closest('#pasta-tris')) return;
    var action = target.getAttribute('data-pt-action');
    if (action === 'toggle-game') openGame();
    if (action === 'toggle-sound') {
      state.soundEnabled = !state.soundEnabled;
      if (state.soundEnabled) {
        initSounds();
        playSound('clink');
        track('sound-enabled');
      }
      render();
      announce(state.soundEnabled ? 'Game sounds enabled.' : 'Game sounds disabled.');
    }
    if (action === 'select-plate') selectPlate(target.getAttribute('data-plate-id'));
    if (action === 'place') placePlayer(Number(target.getAttribute('data-index')));
    if (action === 'rematch') restartRound();
    if (action === 'reveal-prize') revealPrize();
    if (action === 'print-prize') {
      track('prize-printed', { prize: state.prize && state.prize.id });
      window.print();
    }
  });

  var mountAttempts = 0;
  var mountTimer = setInterval(function () {
    mountAttempts += 1;
    mount();
    if (mountAttempts >= 120) clearInterval(mountTimer);
  }, 100);
})();
