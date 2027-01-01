// When the site reopens: January 1, 2027 at 6:00 PM EST.
const END = new Date('2027-01-01T18:00:00-05:00').getTime();

const page = () => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Under Maintenance | Clearwater High School</title>
<style>
  body { margin:0; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
    background:#0b2d5c; color:#fff; font-family:Georgia,serif; text-align:center; padding:20px; box-sizing:border-box; }
  .site { position:relative; width:260px; height:220px; }
  .mast { position:absolute; left:40px; bottom:24px; width:16px; height:180px;
    background:repeating-linear-gradient(45deg,#f5b700 0 8px,#c98f00 8px 16px); }
  .arm { position:absolute; left:20px; top:16px; width:210px; height:12px; background:#f5b700; }
  .hook { position:absolute; left:180px; top:28px; width:3px; height:80px; background:#ddd;
    transform-origin:top; animation:swing 2s ease-in-out infinite alternate; }
  .hook::after { content:""; position:absolute; left:-18px; top:80px; width:39px; height:28px; background:#d9534f; }
  .barrier { position:absolute; bottom:0; width:100%; height:26px; border-radius:4px;
    background:repeating-linear-gradient(45deg,#f5b700 0 20px,#222 20px 40px);
    background-size:57px 100%; animation:slide 1s linear infinite; }
  @keyframes swing { from { transform:rotate(14deg); } to { transform:rotate(-14deg); } }
  @keyframes slide { to { background-position:57px 0; } }
  h1 { font-size:1.6rem; margin:28px 0 12px; }
  #timer { font-size:2.6rem; font-family:Consolas,monospace; color:#f5b700; }
</style>
</head>
<body>
  <div class="site"><div class="mast"></div><div class="arm"></div><div class="hook"></div><div class="barrier"></div></div>
  <h1>Clearwater High School Website - Under maintenance</h1>
  <div id="timer">--:--:--</div>
  <p>We expect to be back at 6:00 PM EST.</p>
<script>
  // Counts from the server's clock, so a wrong device clock does not matter.
  const left = ${END - Date.now()}, started = performance.now();
  function tick() {
    const s = Math.max(0, Math.ceil((left - (performance.now() - started)) / 1000));
    document.getElementById('timer').textContent =
      [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
    if (s === 0) return location.reload();
    setTimeout(tick, 250);
  }
  tick();
</script>
</body>
</html>`;

module.exports = (req, res, next) => {
  if (Date.now() >= END) return next();
  res.status(503).set('Cache-Control', 'no-store').send(page());
};
