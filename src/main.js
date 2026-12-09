import bakedEpisodes, { playlistId } from "virtual:playlist";

const revealEls = document.querySelectorAll("[data-reveal]");

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.16, rootMargin: "0px 0px -8% 0px" }
  );

  revealEls.forEach((el) => observer.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"));
}

const listEl = document.querySelector("#fixture-list");
const mount = document.querySelector("#yt-mount");
const clockEl = document.querySelector("#match-clock");
const clockBadge = document.querySelector(".clock-badge");
const titleEl = document.querySelector("#now-title");
const tagEl = document.querySelector("#player-tag");
const fillEl = document.querySelector("#stamina-fill");
const staminaEl = document.querySelector(".stamina");
const countEl = document.querySelector("#tape-count");
const statusEl = document.querySelector("#play-status");
const playBtn = document.querySelector("#btn-play");
const prevBtn = document.querySelector("#btn-prev");
const nextBtn = document.querySelector("#btn-next");
const muteBtn = document.querySelector("#btn-mute");
const filterBtns = document.querySelectorAll("[data-filter]");

if (listEl && mount && bakedEpisodes.length) {
  let filter = "all";
  let index = 0;
  let player = null;
  let ready = false;
  let pendingPlay = false;
  let playlistSynced = false;
  let userChose = false;
  let episodes = bakedEpisodes.map((episode) => ({ ...episode }));

  const visible = () => episodes.filter((episode) => filter === "all" || episode.full);

  const shortName = (title) => {
    const word = title.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/)[0] || "STRIKER";
    return word.slice(0, 10).toUpperCase();
  };

  const formatTime = (total) => {
    const whole = Math.max(0, Math.floor(total || 0));
    const seconds = whole % 60;
    const minutes = Math.floor(whole / 60) % 60;
    const hours = Math.floor(whole / 3600);
    const pad = (value) => String(value).padStart(2, "0");
    if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    return `${minutes}:${pad(seconds)}`;
  };

  const setControlsEnabled = (enabled) => {
    for (const button of [playBtn, prevBtn, nextBtn, muteBtn]) {
      button.disabled = !enabled;
    }
  };

  const updateChrome = (episode) => {
    titleEl.textContent = episode.title || "Loading the latest tape…";
    tagEl.textContent = episode.title ? shortName(episode.title) : "STRIKER";
    statusEl.textContent = episode.title ? `Now playing ${episode.title}` : "Loading the latest tape";
    const frame = player?.getIframe?.();
    if (frame) frame.title = `Well Struck: ${episode.title}`;
  };

  const renderList = () => {
    const current = episodes[index];
    const rows = visible();
    countEl.textContent =
      filter === "full" ? `${rows.length} matches` : `${rows.length} tapes`;
    listEl.replaceChildren();

    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "fixture-empty";
      empty.textContent = "No full matches in this list.";
      listEl.append(empty);
      return;
    }

    rows.forEach((episode, rowIndex) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "fix-btn";
      if (episode.id === current.id) button.setAttribute("aria-current", "true");

      const num = document.createElement("span");
      num.className = "fix-num";
      num.textContent = String(rowIndex + 1).padStart(2, "0");

      const copy = document.createElement("span");
      copy.className = "fix-copy";

      const name = document.createElement("span");
      name.className = "fix-title";
      name.textContent = episode.title || "Loading…";

      const meta = document.createElement("span");
      meta.className = "fix-meta";
      meta.append(document.createTextNode(episode.length || "—"));

      const tag = document.createElement("span");
      tag.className = episode.full ? "tag tag-full" : "tag tag-clip";
      tag.textContent = episode.full ? "Match" : "Clip";
      meta.append(tag);

      copy.append(name, meta);
      button.append(num, copy);
      button.addEventListener("click", () => choose(episode, true));
      item.append(button);
      listEl.append(item);
    });
  };

  const choose = (episode, autoplay) => {
    userChose = true;
    const nextIndex = episodes.findIndex((item) => item.id === episode.id);
    if (nextIndex < 0) return;
    index = nextIndex;
    pendingPlay = autoplay;
    renderList();
    updateChrome(episode);
    fillEl.style.width = "0%";
    staminaEl.setAttribute("aria-valuenow", "0");
    if (!ready || !player?.loadVideoById) return;
    if (autoplay) player.loadVideoById(episode.id);
    else player.cueVideoById(episode.id);
  };

  const step = (direction) => {
    const rows = visible();
    if (!rows.length) return;
    const current = episodes[index];
    let position = rows.findIndex((episode) => episode.id === current.id);
    if (position < 0) position = direction > 0 ? -1 : 0;
    const next = rows[(position + direction + rows.length) % rows.length];
    choose(next, true);
  };

  const syncTransport = () => {
    if (!ready) return;
    let playing = false;
    let muted = false;
    try {
      playing = player.getPlayerState() === window.YT.PlayerState.PLAYING;
      muted = player.isMuted();
    } catch {
      return;
    }
    playBtn.textContent = playing ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
    muteBtn.textContent = muted ? "Sound" : "Mute";
    muteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    playBtn.classList.toggle("is-on", playing);
    muteBtn.classList.toggle("is-on", muted);
  };

  const tick = () => {
    if (!ready) return;
    syncPlaylist();
    applyPlayerDetails();
    try {
      const current = player.getCurrentTime() || 0;
      const duration = player.getDuration() || 0;
      const label = formatTime(current);
      clockEl.textContent = label;
      clockBadge.setAttribute("aria-label", `Playback time ${label}`);
      const percent = duration ? Math.min(100, Math.round((current / duration) * 100)) : 0;
      fillEl.style.width = `${percent}%`;
      staminaEl.setAttribute("aria-valuenow", String(percent));
    } catch {
      /* player not ready for a read yet */
    }
  };

  const knownEpisodes = new Map(bakedEpisodes.map((episode) => [episode.id, episode]));

  const episodeFromId = (id) => {
    const known = knownEpisodes.get(id);
    if (known) return { ...known };
    return { id, title: "", length: "", seconds: 0, when: "", full: false };
  };

  const applyPlayerDetails = () => {
    if (!player?.getVideoData) return;
    let data = {};
    let seconds = 0;
    try {
      data = player.getVideoData() || {};
      seconds = Math.round(player.getDuration() || 0);
    } catch {
      return;
    }
    if (!data.video_id) return;
    const episode = episodes.find((item) => item.id === data.video_id);
    if (!episode) return;
    let changed = false;
    if (data.title && !episode.title) {
      episode.title = data.title;
      changed = true;
    }
    if (!episode.seconds && seconds) {
      episode.seconds = seconds;
      episode.length = formatTime(seconds);
      episode.full = seconds >= 600;
      changed = true;
    }
    if (!changed) return;
    if (episodes[index]?.id === episode.id) updateChrome(episode);
    renderList();
  };

  const fillMissingTitles = () => {
    for (const episode of episodes) {
      if (episode.title) continue;
      const id = episode.id;
      fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`
      )
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data?.title) return;
          const current = episodes.find((item) => item.id === id);
          if (!current || current.title) return;
          current.title = data.title;
          if (episodes[index]?.id === id) updateChrome(current);
          renderList();
        })
        .catch(() => {});
    }
  };

  const syncPlaylist = () => {
    if (playlistSynced || !player?.getPlaylist) return;
    let ids = [];
    let data = {};
    let playlistIndex = 0;
    try {
      ids = player.getPlaylist() || [];
      data = player.getVideoData() || {};
      playlistIndex = player.getPlaylistIndex() || 0;
    } catch {
      return;
    }
    const unique = [...new Set(ids.filter((id) => typeof id === "string" && id))];
    if (!unique.length) return;
    playlistSynced = true;
    const selectedId = userChose
      ? episodes[index]?.id
      : data.video_id || unique[playlistIndex] || unique[0];
    episodes = unique.map(episodeFromId);
    const playing = episodes.find((episode) => episode.id === data.video_id);
    if (playing && data.title && !playing.title) playing.title = data.title;
    const nextIndex = episodes.findIndex((episode) => episode.id === selectedId);
    index = nextIndex >= 0 ? nextIndex : 0;
    renderList();
    updateChrome(episodes[index]);
    fillMissingTitles();
    applyPlayerDetails();
  };

  const onReady = (event) => {
    player = event.target;
    ready = true;
    const frame = player.getIframe();
    frame.setAttribute(
      "allow",
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    );
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    setControlsEnabled(true);
    if (pendingPlay) player.loadVideoById(episodes[index].id);
    else if (player.getPlayerState() === window.YT.PlayerState.PLAYING) player.pauseVideo();
    syncPlaylist();
    if (!playlistSynced) updateChrome(episodes[index]);
    syncTransport();
  };

  const createPlayer = () => {
    player = new window.YT.Player("yt-mount", {
      host: "https://www.youtube-nocookie.com",
      width: "100%",
      height: "100%",
      playerVars: {
        listType: "playlist",
        list: playlistId,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        autoplay: 0,
        origin: window.location.origin,
      },
      events: {
        onReady,
        onStateChange: () => {
          syncTransport();
          syncPlaylist();
          applyPlayerDetails();
        },
      },
    });
  };

  playBtn.addEventListener("click", () => {
    if (!ready) return;
    const playing = player.getPlayerState() === window.YT.PlayerState.PLAYING;
    if (playing) player.pauseVideo();
    else player.playVideo();
  });
  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));
  muteBtn.addEventListener("click", () => {
    if (!ready) return;
    if (player.isMuted()) player.unMute();
    else player.mute();
    syncTransport();
  });

  filterBtns.forEach((button) => {
    button.addEventListener("click", () => {
      filter = button.dataset.filter;
      filterBtns.forEach((other) => {
        other.setAttribute("aria-pressed", String(other === button));
      });
      renderList();
    });
  });

  listEl.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...listEl.querySelectorAll("button")];
    const current = buttons.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    buttons[(current + direction + buttons.length) % buttons.length].focus();
  });

  renderList();
  window.setInterval(tick, 500);

  if (window.YT?.Player) createPlayer();
  else {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      createPlayer();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.append(tag);
  }
} else if (titleEl) {
  titleEl.textContent = "The latest tape could not be loaded.";
}
