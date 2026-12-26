/* BR Family Manager — живая панель бота.
 * Подключить в index.html одной строкой перед </body>:
 *   <script src="bot-live.js"></script>
 * Работает поверх уже созданного supabaseClient.
 */
(function () {
  "use strict";

  const POLL_MS = 3000;
  const CHAT_MS = 5000;

  if (typeof supabaseClient === "undefined") {
    console.warn("bot-live: supabaseClient не найден");
    return;
  }

  function esc(value) {
    return String(value === null || value === undefined ? "" : value).replace(
      /[&<>"']/g,
      function (ch) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
      }
    );
  }

  function toast(text, type) {
    if (typeof showToast === "function") {
      showToast(text, type || "success");
    } else {
      console.log("bot-live:", text);
    }
  }

  function num(value, digits) {
    if (value === null || value === undefined || value === "") return "—";
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return "—";
    return parsed.toFixed(digits === undefined ? 1 : digits);
  }

  async function sendCommand(command, payload) {
    const { data, error } = await supabaseClient.auth.getUser();

    if (error || !data || !data.user) {
      toast("Сначала войди в аккаунт", "error");
      return false;
    }

    const result = await supabaseClient.from("bot_commands").insert({
      user_id: data.user.id,
      command: command,
      payload: payload || {}
    });

    if (result.error) {
      toast("Команда не отправлена: " + result.error.message, "error");
      return false;
    }

    toast("Команда «" + command + "» отправлена боту", "success");
    return true;
  }

  function buildCard() {
    const section = document.getElementById("botSection");

    if (!section || document.getElementById("brLiveCard")) return;

    const card = document.createElement("div");
    card.className = "card";
    card.id = "brLiveCard";
    card.innerHTML = [
      '<p class="note" id="brLiveInfo">Ждём первый отчёт от бота.</p>',
      '<div class="bot-controls">',
      '<button class="bot-start" onclick="brPanelStop()">■ Остановить движение</button>',
      '</div>',

      '<h3>Написать в чат</h3>',
      '<input id="brChatText" placeholder="Текст или команда с /">',
      '<button onclick="brPanelChat()">Отправить</button>',
      '<button class="secondary" onclick="brPanelFamMenu()">/fammenu</button>',

      '<h3>Идти к координатам</h3>',
      '<input id="brMoveX" placeholder="X">',
      '<input id="brMoveY" placeholder="Y">',
      '<input id="brMoveZ" placeholder="Z">',
      '<button onclick="brPanelMove()">Идти</button>',

      '<h3>Пригласить в семью</h3>',
      '<input id="brInviteTarget" placeholder="ID игрока или ник рядом">',
      '<button onclick="brPanelInvite()">Пригласить</button>',

      '<h3>Диалог и кнопки</h3>',
      '<p class="note" id="brLiveDialog">Диалог: нет</p>',
      '<button class="secondary" onclick="brPanelDialog(0)">Кнопка 1, строка 0</button>',
      '<button class="secondary" onclick="brPanelDialog(1)">Кнопка 2, строка 1</button>',

      '<h3>Чат бота</h3>',
      '<div id="brChatLog" class="note">Пока пусто.</div>'
    ].join("");

    section.appendChild(card);

    const chatField = document.getElementById("brChatText");
    if (chatField) {
      chatField.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          brPanelChat();
        }
      });
    }
  }

  async function refreshStatus() {
    const { data, error } = await supabaseClient
      .from("bot_status")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    const badge = document.getElementById("botStatus");
    const live = document.getElementById("brLiveState");
    const info = document.getElementById("brLiveInfo");

    if (error) {
      if (live) {
        live.textContent = "Ошибка чтения статуса";
        live.className = "bot-status offline";
      }
      return;
    }

    if (!data) {
      if (live) {
        live.textContent = "Бот не присылал статус";
        live.className = "bot-status offline";
      }
      return;
    }

    const online = Boolean(data.online);

    if (badge) {
      badge.textContent = online ? "Онлайн" : "Оффлайн";
      badge.className = online ? "bot-status online" : "bot-status offline";
    }

    if (live) {
      live.textContent = online ? "Онлайн" : "Оффлайн";
      live.className = online ? "bot-status online" : "bot-status offline";
    }

    if (info) {
      const updated = data.updated_at
        ? new Date(data.updated_at).toLocaleString("ru-RU")
        : "—";

      info.innerHTML = [
        "<b>" + esc(data.nick || "—") + "</b>",
        " ID " + esc(data.player_id),
        " · " + esc(data.server || "—"),
        "<br>XYZ: " + num(data.x, 2) + ", " + num(data.y, 2) + ", " + num(data.z, 2),
        " · интерьер " + esc(data.interior),
        "<br>HP " + num(data.health, 0) + " · броня " + num(data.armour, 0),
        " · деньги " + esc(data.money),
        " · lvl " + esc(data.level) + " · ping " + esc(data.ping),
        "<br>Транспорт: " + (data.in_vehicle ? esc(data.vehicle_id) : "нет"),
        " · движение: " + (data.moving ? "идёт" : "стоит"),
        "<br><small>Обновлено: " + esc(updated) + "</small>"
      ].join("");
    }
  }

  async function loadChat() {
    const log = document.getElementById("brChatLog");
    if (!log) return;

    const { data, error } = await supabaseClient
      .from("bot_chat")
      .select("id, message, created_at")
      .order("id", { ascending: false })
      .limit(60);

    if (error || !data) {
      log.textContent = "Чат недоступен: " + (error ? error.message : "нет данных");
      return;
    }

    if (!data.length) {
      log.textContent = "Пока пусто.";
      return;
    }

    log.innerHTML = data.map(function (item) {
      return (
        '<div style="padding:3px 0;border-bottom:1px solid rgba(148,163,255,0.12)">' +
        '<small style="opacity:.6">' +
        esc(new Date(item.created_at).toLocaleTimeString("ru-RU")) +
        "</small> " + esc(item.message) +
        "</div>"
      );
    }).join("");
  }

  window.brPanelChat = function () {
    const field = document.getElementById("brChatText");
    const text = field ? field.value.trim() : "";

    if (!text) {
      toast("Пустое сообщение", "warning");
      return;
    }

    sendCommand("chat", { text: text }).then(function (ok) {
      if (ok && field) field.value = "";
    });
  };

  window.brPanelFamMenu = function () {
    sendCommand("command", { text: "/fammenu" });
  };

  window.brPanelMove = function () {
    const x = Number(document.getElementById("brMoveX").value);
    const y = Number(document.getElementById("brMoveY").value);
    const z = Number(document.getElementById("brMoveZ").value);

    if (![x, y, z].every(Number.isFinite)) {
      toast("Координаты X, Y, Z должны быть числами", "warning");
      return;
    }

    sendCommand("move", { x: x, y: y, z: z });
  };

  window.brPanelStop = function () {
    sendCommand("stop", {});
  };

  window.brPanelInvite = function () {
    const field = document.getElementById("brInviteTarget");
    const target = field ? field.value.trim() : "";

    if (!target) {
      toast("Укажи ID или ник игрока", "warning");
      return;
    }

    sendCommand("invite", { target: target });
  };

  window.brPanelDialog = function (line) {
    sendCommand("dialog", { r: 1, l: line });
  };

  document.addEventListener("DOMContentLoaded", function () {
    buildCard();
    refreshStatus();
    loadChat();

    setInterval(refreshStatus, POLL_MS);
    setInterval(loadChat, CHAT_MS);
  });
})();
