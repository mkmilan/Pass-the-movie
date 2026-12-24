import {Brand,CameraIcon,How} from './brand';
import StartLink from './start-link';
export default function Home(){
  return <main className="stage home">
    <Brand/>
    <div className="still poster"><img src="/night-shift.webp" alt="A friend holding out a tiny disco ball on a neon-lit street"/></div>
    <div className="center">
      <h1>Five friends.<br/>One movie.</h1>
      <p>Record three seconds.<br/>Pass the last frame to a friend.</p>
    </div>
    <StartLink><CameraIcon/>Start a movie</StartLink>
    <a className="ptm-secondary" href="/movies">My movies</a>
    <How/>
    <footer><a href="/privacy">Privacy</a> · <a href="/report">Report a concern</a> · Test version</footer>
  </main>;
}
