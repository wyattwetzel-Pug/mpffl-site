/* 3D for the Kits tab. We only have flat pictures, so each piece is puffed out into a solid from its own outline: thickest
   in the middle, closing up at the edges, with one picture on the front half and the other side's on the back half.
   It is drawn only while a piece is turning; at rest the plain picture shows. kits.js calls draw() and rest(). */
(() => {
  "use strict";

  // How thick each piece is, and how far in from its edge it reaches full thickness (both as a share of its shorter side).
  const SHAPES = { helmet: [.36, .5], jersey: [.13, .2], pants: [.15, .16], cleats: [.2, .3] };
  const GRID = 120; // squares along the longer side
  const FAR = 6; // how far away the eye is, in half heights

  const board = document.createElement("canvas");
  let gl = null;
  let at = null; // where the program's inputs are

  function start() {
    gl = board.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) return false;
    const program = gl.createProgram();
    const add = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    };
    add(gl.VERTEX_SHADER, `
      attribute vec3 spot; attribute vec3 normal; attribute vec2 paint; attribute vec2 cut;
      uniform float turn; uniform vec2 size;
      varying vec3 facing; varying vec2 onPaint; varying vec2 onCut;
      void main() {
        float c = cos(turn), s = sin(turn);
        vec3 p = vec3(spot.x * c + spot.z * s, spot.y, spot.z * c - spot.x * s);
        facing = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
        onPaint = paint; onCut = cut;
        float near = ${FAR}.0 / (${FAR}.0 - p.z);
        gl_Position = vec4(p.x * near * size.x, p.y * near * size.y, -p.z / 8.0, 1.0);
      }`);
    add(gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D picture; uniform sampler2D outline;
      varying vec3 facing; varying vec2 onPaint; varying vec2 onCut;
      void main() {
        if (texture2D(outline, onCut).a < 0.5) discard;
        float lit = max(dot(normalize(facing), normalize(vec3(-0.35, 0.4, 0.85))), 0.0);
        float shine = pow(lit, 18.0) * 0.05;
        gl_FragColor = vec4(texture2D(picture, onPaint).rgb * (0.5 + 0.58 * lit) + shine, 1.0);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    at = {};
    for (const name of ["spot", "normal", "paint", "cut"]) {
      at[name] = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at[name]);
    }
    for (const name of ["turn", "size", "picture", "outline"]) at[name] = gl.getUniformLocation(program, name);
    gl.uniform1i(at.picture, 0);
    gl.uniform1i(at.outline, 1);
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  const sheet = (width, height) => Object.assign(document.createElement("canvas"), { width, height });

  // One side as it looks on screen: its picture (turned around if need be), or a dark shape saying there is none.
  function flat(side) {
    const img = side.querySelector("img");
    if (!img.complete || !img.naturalWidth) return null;
    const canvas = sheet(img.naturalWidth, img.naturalHeight);
    const pen = canvas.getContext("2d");
    if (img.classList.contains("flip")) { pen.translate(canvas.width, 0); pen.scale(-1, 1); }
    pen.drawImage(img, 0, 0);
    if (side.querySelector(".kitblank")) {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalCompositeOperation = "source-in";
      pen.fillStyle = "#243026";
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.globalCompositeOperation = "source-atop";
      pen.fillStyle = "#f4efe2";
      pen.textAlign = "center";
      const letters = Math.round(canvas.width / 13);
      pen.font = `600 ${letters}px Newsreader, serif`;
      pen.fillText("No back", canvas.width / 2, canvas.height * .46);
      pen.fillText("picture yet", canvas.width / 2, canvas.height * .46 + letters * 1.2);
    }
    return canvas;
  }

  function texture(canvas) {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    return made;
  }

  // How thick the piece is at each grid point: nothing outside its outline, rounding up to full thickness inside it.
  function depths(front, across, down, deep, reach) {
    const small = sheet(across + 1, down + 1).getContext("2d", { willReadFrequently: true });
    small.drawImage(front, 0, 0, across + 1, down + 1);
    const alpha = small.getImageData(0, 0, across + 1, down + 1).data;
    const wide = across + 1;
    const far = new Float32Array(wide * (down + 1));
    for (let i = 0; i < far.length; i++) far[i] = alpha[i * 4 + 3] > 127 ? 1e4 : 0;
    const get = (x, y) => (x < 0 || y < 0 || x > across || y > down ? 0 : far[y * wide + x]);
    for (const way of [1, -1]) {
      for (let j = 0; j <= down; j++) {
        for (let i = 0; i <= across; i++) {
          const x = way > 0 ? i : across - i;
          const y = way > 0 ? j : down - j;
          far[y * wide + x] = Math.min(far[y * wide + x], get(x - way, y) + 1, get(x, y - way) + 1,
            get(x - way, y - way) + 1.41, get(x + way, y - way) + 1.41);
        }
      }
    }
    const full = Math.max(2, reach * Math.min(across, down));
    let high = Float32Array.from(far, (d) => {
      const part = 1 - Math.min(d / full, 1);
      return deep * Math.sqrt(1 - part * part);
    });
    for (let pass = 0; pass < 3; pass++) { // smooth out the steps
      high = high.map((value, i) => {
        if (!value) return 0;
        const x = i % wide;
        const y = (i - x) / wide;
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += high[(y + dy) * wide + x + dx] || 0;
        return sum / 9;
      });
    }
    return high;
  }

  // The solid for a front picture and a back picture.
  function solid(front, back, [thick, reach]) {
    const aspect = front.width / front.height;
    const across = aspect >= 1 ? GRID : Math.max(8, Math.round(GRID * aspect));
    const down = aspect >= 1 ? Math.max(8, Math.round(GRID / aspect)) : GRID;
    const deep = thick * 2 * Math.min(1, aspect);
    const high = depths(front, across, down, deep, reach);
    const wide = across + 1;
    const step = (2 * aspect) / across;
    const get = (x, y) => high[Math.max(0, Math.min(down, y)) * wide + Math.max(0, Math.min(across, x))];
    // The back picture's outline is rarely the same shape, so a slightly larger copy sits under it to fill any gap.
    const behind = sheet(back.width, back.height);
    const pen = behind.getContext("2d");
    for (const grow of [1.16, 1.07, 1]) pen.drawImage(back, back.width * (1 - grow) / 2, back.height * (1 - grow) / 2, back.width * grow, back.height * grow);

    const halves = [1, -1].map((way) => {
      const data = [];
      for (let y = 0; y <= down; y++) {
        for (let x = 0; x <= across; x++) {
          const u = x / across;
          const v = y / down;
          data.push((u * 2 - 1) * aspect, 1 - v * 2, way * get(x, y),
            -(get(x + 1, y) - get(x - 1, y)) / (2 * step), (get(x, y + 1) - get(x, y - 1)) / (2 * step), way,
            way > 0 ? u : 1 - u, v, u, v);
        }
      }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      return buffer;
    });
    const order = [];
    for (let y = 0; y < down; y++) {
      for (let x = 0; x < across; x++) {
        const a = y * wide + x;
        order.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
      }
    }
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    return { halves, indices, count: order.length, outline: texture(front), pictures: [texture(front), texture(behind)] };
  }

  const built = new Map();
  function model(piece, front, back) {
    const key = [front, back].map((s) => `${s.querySelector("img").getAttribute("src")}${s.querySelector(".kitblank") ? "?" : ""}` +
      (s.querySelector("img").classList.contains("flip") ? "<" : "")).join("|");
    if (!built.has(key)) {
      const [a, b] = [flat(front), flat(back)];
      if (!a || !b) return null;
      built.set(key, { ...solid(a, b, SHAPES[piece]), width: a.width, height: a.height });
    }
    return built.get(key);
  }

  // Draw a piece turned to an angle (degrees). False when it can't be: no 3D in this browser, or pictures still loading.
  function draw(turn, angle) {
    if (!gl && !start()) return false;
    const sides = [...turn.querySelectorAll(":scope > .kitside")];
    const piece = turn.closest("figure").className.replace("kit-", "");
    const showing = sides.find((s) => !s.hidden);
    if (showing) { // remember the room the flat picture took
      const img = showing.querySelector("img");
      if (img.offsetHeight) { turn.dataset.boxw = img.offsetWidth; turn.dataset.boxh = img.offsetHeight; }
    }
    const boxW = Number(turn.dataset.boxw);
    const boxH = Number(turn.dataset.boxh);
    if (!boxH) return false;

    // Two sides make one solid. Cleats with heel pictures have a second one, seen from the quarter turns.
    const half = ((angle % 180) + 180) % 180;
    const quarter = sides.length === 4 && Math.abs(half - 90) < 45;
    const first = quarter ? 1 : 0;
    const made = model(piece, sides[first], sides[(first + sides.length / 2) % sides.length]);
    if (!made) return false;

    let view = turn.querySelector(":scope > canvas");
    if (!view) {
      view = document.createElement("canvas");
      view.className = "kit3d";
      turn.append(view);
    }
    const width = turn.clientWidth;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    for (const canvas of [board, view]) {
      const [w, h] = [Math.round(width * sharp), Math.round(boxH * sharp)];
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }
    view.style.width = `${width}px`;
    view.style.height = `${boxH}px`;
    sides.forEach((s) => { s.hidden = true; });

    const tall = Math.min(boxW / made.width, boxH / made.height) * made.height; // the picture's height on screen
    gl.viewport(0, 0, board.width, board.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(at.turn, (angle - (quarter ? 90 : 0)) * Math.PI / 180);
    gl.uniform2f(at.size, tall / width, tall / boxH);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, made.indices);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, made.outline);
    gl.activeTexture(gl.TEXTURE0);
    made.halves.forEach((buffer, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(at.spot, 3, gl.FLOAT, false, 40, 0);
      gl.vertexAttribPointer(at.normal, 3, gl.FLOAT, false, 40, 12);
      gl.vertexAttribPointer(at.paint, 2, gl.FLOAT, false, 40, 24);
      gl.vertexAttribPointer(at.cut, 2, gl.FLOAT, false, 40, 32);
      gl.bindTexture(gl.TEXTURE_2D, made.pictures[i]);
      gl.drawElements(gl.TRIANGLES, made.count, gl.UNSIGNED_SHORT, 0);
    });
    const pen = view.getContext("2d");
    pen.clearRect(0, 0, view.width, view.height);
    pen.drawImage(board, 0, 0);
    return true;
  }

  const rest = (turn) => turn.querySelector(":scope > canvas")?.remove();

  window.KIT3D = { draw, rest };
})();
