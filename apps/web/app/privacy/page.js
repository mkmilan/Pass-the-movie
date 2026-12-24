export const metadata={title:'Privacy and recording rules — Pass the Movie',robots:{index:false,follow:false}};
export default function Privacy(){
  return <main className="mx-auto flex min-h-dvh max-w-[440px] flex-col gap-4 px-6 py-8">
    <a href="/" className="font-black">PASS THE MOVIE.</a>
    <h1 className="text-3xl font-black">Privacy and recording rules</h1>
    <p className="rounded-xl bg-indigo-950 p-3 text-sm font-bold">Private test for adults. Record objects or scenery only. Keep faces, private conversations and identifying information out of the recording.</p>
    <h2 className="text-lg font-bold">Your recording</h2>
    <p>Retakes stay on your phone until you submit. During this test Render processes recordings and MongoDB Atlas stores the clips and movie in Frankfurt. The app uses your camera and microphone when recording. Only the last frame of an accepted scene is shown to the next contributor. After all five scenes are accepted and processed, contributors can watch and download the completed movie.</p>
    <h2 className="text-lg font-bold">Who can play</h2>
    <p>Participants must be 18 or older, have permission from everyone identifiable in the clip, and have rights to the recorded material. Do not record minors or other people without permission. No unlawful, abusive or infringing recordings.</p>
    <h2 className="text-lg font-bold">How long we keep it</h2>
    <p>Unfinished movies expire after seven days. Completed movies are available for seven days after publication. Raw clips and intermediate files are scheduled for removal after processing. Access expires before asynchronous storage cleanup completes. Minimal deletion records may be retained temporarily to catch late files.</p>
    <h2 className="text-lg font-bold">Deleting a movie</h2>
    <p>The creator or any accepted contributor can revoke access to the entire movie and request removal of stored media. Pending contributors can abandon their own turn. Copies already downloaded or shared elsewhere cannot be recalled by the app.</p>
    <h2 className="text-lg font-bold">Optional reminders</h2>
    <p>Alerts store a browser push subscription with your participant access. Turn them off from the waiting screen. We remove the subscription after delivery of the final alert or during cleanup. A calendar reminder is a separate event you save and manage yourself. Its link requires your browser session.</p>
    <h2 className="text-lg font-bold">Private links and reports</h2>
    <p>Keep your recovery link private. An invitation is for the next turn only. This test uses a browser session cookie and stores no account profile. Reports contain a category and optional movie identifier, not video or a private access link.</p>
    <p>Contact the test organizer about access or deletion. Use the report form for concerns. It is not monitored in real time.</p>
    <a className="ptm-secondary" href="/report">Report a concern</a>
  </main>;
}
