const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await fetch("http://127.0.0.1:9223/json").then((response) => response.json());
const page = targets.find((target) => target.type === "page");
if (!page) throw new Error("No Chrome page target found");

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve);
  socket.addEventListener("error", reject);
});

let nextId = 1;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  const waiter = pending.get(message.id);
  if (!waiter) return;
  pending.delete(message.id);
  message.error
    ? waiter.reject(new Error(message.error.message))
    : waiter.resolve(message.result);
});

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        "Browser evaluation failed",
    );
  }
  return result.result?.value;
};

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.setUserAgentOverride", {
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36 MKT88Android",
  });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  await send("Page.navigate", { url: "http://localhost:8888/result/magnum" });

  for (let attempt = 0; attempt < 80; attempt++) {
    await sleep(250);
    const ready = await evaluate(
      `Boolean(document.querySelector(".mkt-pager-track") && ` +
        `document.querySelectorAll(".mkt-pager-track > *").length === 11)`,
    ).catch(() => false);
    if (ready) break;
    if (attempt === 79) {
      const debug = await evaluate(`({
        url: location.href,
        title: document.title,
        text: (document.body?.innerText || "").slice(0, 500),
        pagers: document.querySelectorAll(".mkt-pager-track").length,
        slides: document.querySelectorAll(".mkt-pager-track > *").length
      })`).catch((error) => ({ error: error.message }));
      throw new Error("Game pager did not render: " + JSON.stringify(debug));
    }
  }
  await sleep(3000);
  // Keep Chrome's native back gesture from leaving the test document.
  await evaluate(`(() => {
    history.pushState({ pagerTest: 1 }, "", location.href);
    history.pushState({ pagerTest: 2 }, "", location.href);
  })()`);

  const layout = await evaluate(`(() => {
    const track = document.querySelector(".mkt-pager-track");
    track.scrollIntoView({ block: "start" });
    const rect = track.getBoundingClientRect();
    const descriptor = (element) =>
      element ? element.tagName + "." + String(element.className || "") : "none";
    const y = Math.max(80, Math.min(innerHeight - 80, rect.top + Math.min(180, rect.height / 2)));
    return {
      width: track.clientWidth,
      pages: track.children.length,
      y,
      startHit: descriptor(document.elementFromPoint(320, y)),
      endHit: descriptor(document.elementFromPoint(70, y))
    };
  })()`);
  await sleep(400);

  const swipe = async (left, settleMs = 450) => {
    const from = left ? 320 : 70;
    const to = left ? 70 : 320;
    await evaluate(`(() => {
      const track = document.querySelector(".mkt-pager-track");
      const names = Object.getOwnPropertyNames(track);
      const propKey = names.find((name) => name.startsWith("__reactProps$"));
      const fiberKey = names.find((name) => name.startsWith("__reactFiber$"));
      let props = propKey ? track[propKey] : null;
      let fiber = fiberKey ? track[fiberKey] : null;
      while (!props?.onTouchStart && fiber) {
        if (fiber.memoizedProps?.onTouchStart) props = fiber.memoizedProps;
        fiber = fiber.return;
      }
      if (!props?.onTouchStart || !props?.onTouchMove || !props?.onTouchEnd) {
        throw new Error("Pager touch handlers not found: " + JSON.stringify({
          names,
          propKeys: props ? Object.keys(props) : [],
          fiberKey,
          propKey
        }));
      }
      const make = (x) => ({ clientX: x, clientY: ${layout.y} });
      const target = document.elementFromPoint(${from}, ${layout.y}) || track;
      props.onTouchStart({
        touches: [make(${from})],
        target,
        preventDefault() {}
      });
      props.onTouchMove({
        touches: [make(${to})],
        preventDefault() {}
      });
      props.onTouchEnd({
        changedTouches: [make(${to})],
        preventDefault() {}
      });
    })()`);
    await sleep(settleMs);
  };
  const state = () =>
    evaluate(`(() => {
      const track = document.querySelector(".mkt-pager-track");
      if (!track) {
        return {
          missing: true,
          url: location.href,
          text: (document.body?.innerText || "").slice(0, 200)
        };
      }
      return { offset: track.scrollLeft, ratio: track.scrollLeft / track.clientWidth };
    })()`);

  const normal = [];
  for (let i = 0; i < 5; i++) {
    await swipe(true);
    normal.push(await state());
  }
  for (let i = 0; i < 5; i++) {
    await swipe(false);
    normal.push(await state());
  }

  const settleAt = async (ratio) => {
    await evaluate(`(() => {
      const track = document.querySelector(".mkt-pager-track");
      track.scrollLeft = ${ratio} * track.clientWidth;
      track.dispatchEvent(new Event("scroll"));
    })()`);
    await sleep(500);
    return state();
  };
  const snapLeft = await settleAt(2.45);
  const snapRight = await settleAt(2.55);

  await evaluate(`(() => {
    const track = document.querySelector(".mkt-pager-track");
    track.scrollLeft = 3 * track.clientWidth;
  })()`);
  await sleep(100);
  await swipe(true, 90);
  await swipe(true, 900);
  const rapid = await state();
  const exact = (item) => Math.abs(item.offset - Math.round(item.ratio) * layout.width) <= 2;
  const result = {
    width: layout.width,
    pages: layout.pages,
    hit: { start: layout.startHit, end: layout.endHit },
    normalOk:
      normal.every(exact) &&
      normal.map((item) => Math.round(item.ratio)).join(",") === "1,2,3,4,5,4,3,2,1,0",
    snapOk:
      exact(snapLeft) &&
      exact(snapRight) &&
      Math.round(snapLeft.ratio) === 2 &&
      Math.round(snapRight.ratio) === 3,
    rapidOk: exact(rapid) && Math.round(rapid.ratio) === 5,
    normal,
    snapLeft,
    snapRight,
    rapid,
  };

  console.log(JSON.stringify(result, null, 2));
  if (!result.normalOk || !result.snapOk || !result.rapidOk || result.pages !== 11) {
    process.exitCode = 1;
  }
} finally {
  socket.close();
}
