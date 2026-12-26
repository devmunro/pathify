import { Asset } from "expo-asset";
import { Ionicons } from "@expo/vector-icons";

const hero = Asset.fromModule(require("../assets/images/landing-hero.jpg"));
const steps = [
  ["Plan your route", "Mark the places you want to pass, review the route and save it for your hike."],
  ["Record on Android", "Start recording at the trailhead. Follow your GPS track, distance and elevation as you walk."],
  ["Invite your friends", "Share a link so friends can follow your progress and cheer you on. Live updates need a connection."],
];

export function WebLanding() {
  return (
    <main className="pathify-site">
      <header>
        <a className="brand" href="/" aria-label="Pathify home"><Ionicons name="trail-sign" size={32} color="#205a2e" />pathify</a>
        <a className="cta" href="/auth/signin">Open Pathify ↗</a>
      </header>
      <section className="intro">
        <div>
          <small>Android · Private beta</small>
          <h1>Your hike.<br /><em>Their cheers.</em></h1>
          <p>Plan a route, record the walk and bring your friends along with a live link.</p>
          <a className="cta" href="/auth/signin">Sign in with Google</a>
          <a className="more" href="#sharing">How sharing works ↓</a>
        </div>
        <figure>
          <img src={hero.uri} alt="Illustration of the route planner and hike library beside a mountain trail" />
          <figcaption>Design preview · Android screens may differ</figcaption>
        </figure>
      </section>
      <section className="steps" aria-label="Using Pathify">
        {steps.map(([title, copy], index) => (
          <article key={title}><small>0{index + 1}</small><h2>{title}</h2><p>{copy}</p></article>
        ))}
      </section>
      <section id="sharing">
        <small>Live sharing</small>
        <h2>Who can follow my hike?</h2>
        <p>Anyone with your link can see your shared location during the hike. Send it only to people you trust. The link has no time limit. Stopping sharing hides your route and leaves a summary. Revoke the link in Settings to remove access.</p>
        <p>Open the link your hiker sent you to follow along. Check the time of the last GPS update before relying on a position.</p>
      </section>
      <style>{`
        html,body,#root{height:auto;min-height:100%;overflow-y:auto;background:#faf9f3}
        .pathify-site{background:#faf9f3;color:#12291d;font:17px/1.55 WorkSans_400Regular,Arial,sans-serif;padding:0 6%;width:100%;box-sizing:border-box;height:100vh;overflow-y:auto}
        .pathify-site>*{max-width:1280px;margin:auto}
        .pathify-site header,.brand,.cta{display:flex;align-items:center}
        .pathify-site header{justify-content:space-between;padding:22px 0;border-bottom:1px solid #d8dfd4}
        .pathify-site a{color:inherit;text-decoration:none}
        .pathify-site .brand{font:800 32px Epilogue_800ExtraBold,Arial,sans-serif;letter-spacing:-1.8px;gap:8px;color:#205a2e}
        .pathify-site .cta{display:inline-flex;background:#194b2c;color:white;border-radius:12px;padding:14px 21px;font-size:15px;font-weight:600}
        .pathify-site .cta:hover{background:#0f3520}
        .intro,.steps{display:grid;align-items:center;grid-template-columns:1fr 1.1fr;gap:5%;padding:44px 0}
        .pathify-site small{font:bold 12px/1.4 Arial,sans-serif;text-transform:uppercase;letter-spacing:1.8px;color:#53683f}
        .pathify-site h1,.pathify-site h2{font-family:Epilogue_800ExtraBold,Arial,sans-serif;line-height:1.06;letter-spacing:-.05em}
        .pathify-site h1{font-size:clamp(44px,5.7vw,82px);margin:22px 0}
        .pathify-site em{color:#22623b;font-style:normal}
        .pathify-site p{color:#465448;max-width:65ch}
        .intro p{max-width:36ch;font-size:clamp(18px,1.55vw,22px);margin:0 0 28px}
        .intro figure{margin:0;position:relative}
        .intro img{display:block;width:100%;aspect-ratio:670/570;border-radius:24px}
        .intro figcaption{font-size:12px;color:#566358;margin-top:8px;text-align:right}
        .intro .more{display:inline-block;margin:16px;font-size:15px;text-decoration:underline;text-underline-offset:5px}
        .steps{grid-template-columns:repeat(3,1fr);align-items:start;border-top:1px solid #d8dfd4}
        .pathify-site h2{font-size:26px;margin:14px 0}
        .steps p{font-size:16px;margin:0}
        .pathify-site #sharing{background:#e6eddf;padding:5%;border-radius:22px;margin-bottom:40px}
        @media(max-width:760px){.intro,.steps{grid-template-columns:1fr;gap:28px;padding:30px 0}.pathify-site .brand{font-size:25px}.pathify-site .cta{padding:12px 14px;font-size:14px}.intro .more{margin:16px 0 0;display:block}.intro h1{font-size:clamp(42px,12vw,68px)}}
      `}</style>
    </main>
  );
}
