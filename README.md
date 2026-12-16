# Kinetica · Pose Studio

A browser-based editor for exploring static muscle demand. Vite serves the Three.js app and its local model, fonts and icons. No external API or account is required.

## Run locally

Use Node.js 24 and run `npm ci`, then `npm run dev`. Open the URL printed by Vite. Keep the server running while using that URL. If the browser reports a refused connection, restart the server with `npm run dev` and reopen the printed URL. Run `npm run build` to generate the static site in `dist/`. Serve that directory at the root of a web origin with WebGL 2 enabled.

## Explore the model

- Start in Warrior II. Select a white marker and drag up or right to increase its main angle. Drag down or left to decrease it. The joint selector and sliders provide access to additional axes. The eye hides markers.
- Drag the background to orbit. Switch to the hand tool to pan. Scroll to zoom. Click a visible structure for its name. Hover over a ranked group to see it through the surrounding tissue.
- Sliders and joint handles stop at contact. A message identifies the two parts involved. Move away from contact or adjust another joint to continue. A saved pose that fails the current collision check stays in storage and cannot replace the current pose.
- Use **Layers → Fade inactive tissue** to see deeper active muscles. By default, groups at or above 5% stay opaque and the outer layer of remaining tissue is blended at 38% opacity. Change either setting or disable fading. The skeleton has its own visibility switch. Gray can mean low demand or tissue outside the calculation.
- Change body mass or add equal hand weights under Model settings. Try a biceps curl with 0 kg and then 5 kg in each hand.
- Search the pose menu by English name, Sanskrit name or alias such as “Warrior 2”. Filter by category and use the arrow keys to browse. Save pose stores angles and loads in this browser.
- Selecting another pose animates from the current position. The camera keeps your angle, zoom and pan throughout the movement. Use **Fit model to view** to recenter after a close-up. Pick a different destination during movement to redirect it, or grab a joint or slider to take over. The system’s reduced motion setting makes changes instantaneous.

The [motion planner](src/motion.js) checks for self-contact and shifts weight between supports. The [step planner](src/steps.js) sets fixed floor targets for heels, forefeet and palms. It can use the hands to support a wide step, or route through Mountain or Downward-Facing Dog. A foot can roll about a planted point. An [inverse kinematics solver](src/plant.js) adjusts the joints to meet the targets while keeping the center of mass over the supports. [Floor placement](src/floor.js) samples the visible anatomy to keep the figure grounded.

The planner checks for drift at keyframes and midpoints, allowing 6 mm of error at a supporting pivot. The visible surface can differ slightly from those landmarks. When checks fail, the planner tries replacement steps. It can follow [intermediate positions](src/approaches.js) in either direction and recalculates the path with the selected load. If it cannot find a continuous path, the figure stays at the start. Each frame estimates balance and muscle demand as a static hold with an assumed friction coefficient of 0.65. The calculation omits acceleration and momentum.

## Pose coverage

The [library](src/library.js) includes the 92 posture entries from the [Yoga Journal A–Z guide](https://www.yogajournal.com/pose-finder/pose-finder?scope=anon) plus 30 other poses and variations. Three additional exercise presets are separate. Yoga traditions have different repertoires and naming conventions. These 122 static approximations do not exhaust all variations. Left and right variants are not counted separately.

Poses are hand-authored joint configurations. The list supplies names and a scope for coverage. Some angles for plank, bridge, splits, downward dog and handstand use the rig's CC BY example motion data as a starting point. The rig cannot reproduce every extreme range, grip or leg crossing. In particular, advanced binds, Lotus, arm balances and inversions can show gaps, tissue overlap or imperfect floor contact.

## What is calculated

The library provides angles to [pose.js](src/pose.js). The solver receives the posed joint transforms and loads. It never uses the preset name or the model's example activation annotations.

1. Forward kinematics rotates the rig, distributing spine and neck changes along their chains. The rig drives shoulder blade motion and blends tissue around joints.
2. [mechanics.js](src/mechanics.js) evaluates gravity at the transformed mass centers of 16 body segments and each loaded palm. The defaults are 70 kg, empty hands and 9.81 m/s².
3. The [balance solver](src/balance.js) adjusts the lean of the body to bring the projected center of mass over the estimated area of support. It groups landmarks within 21 mm of the floor and allows pressure to shift up to 44 mm within a contact patch. The upward forces must support the combined weight of the body and hand loads while balancing their moments. These contact dimensions are modeling assumptions. The forces have no force plate calibration.
4. For each modeled axis the required moment is the negative sum of external moments on the distal segments. The optimizer minimizes the sum of squared activations subject to matching that moment, with each activation between zero and one. Each group's peak torque in N·m is an illustrative, fixed parameter. For groups with more than one action, the display uses the highest demand. These separate axis solutions do not enforce simultaneous multi-joint muscle equilibrium.
5. [smooth.js](src/smooth.js) subdivides each indexed surface, smooths the shape and normals and interpolates its skeletal weights and palette coordinates. [ribs.js](src/ribs.js) rounds the external oblique and erector spinae near the ribs and blends their motion with nearby rib vertices. [hip.js](src/hip.js) fits the pelvic and thigh attachments of the gluteus maximus and the pelvic ends of the long hamstrings to the corresponding bone surfaces. These adjustments are specific to the included rig. They do not simulate tissue contact or affect the activation estimates. [view.js](src/view.js) colors the rig and draws a depth pass before blending the nearest connective and inactive muscle surfaces separately. This avoids stacking transparent surfaces over deep muscles. [main.js](src/main.js) ranks the estimates. A percentage is a fraction of the assumed torque capacity. It is not a measurement of muscle excitation or a percentage of maximal EMG.

For forward trunk flexion the model shares demand between rectus abdominis (80 N·m) and both obliques acting together (40 N·m combined). Side bending uses the obliques (50 N·m) and quadratus lumborum (35 N·m) on the side opposing the external moment. These are illustrative allocations of the model's existing total capacities. The [anatomical actions](https://www.kenhub.com/en/library/anatomy/the-lateral-abdominal-muscles) inform which muscles participate. The allocation and predicted percentages have no individual calibration. The [Scale preset](https://iyengarbks.yoga/pose/tolasana) approximates a crossed-leg hand balance. Its support comes from palm placement and leg clearance.

[collision.js](src/collision.js) checks overlapping groups of spheres attached to the posed skeleton, including the heels, forefeet, toes, palms and fingers. It tests short sweeps along manual edits and checks preset and saved positions before displaying them. Connected body parts share tissue at joints, so the checks omit their shared ends. These shapes approximate the anatomy. Close contact can still leave small gaps or local intersections. Contact limits motion without adding forces to the load estimate.

The model assumes static floor-supported holds. Arbitrary joint edits may allow floating limbs or impossible stances. The balance check cannot establish a pose's safety. Wall support, contact between body parts, dynamic forces, tendon stretch, passive forces, individual muscle lengths, rotational stabilization and co-contraction are not solved. Unmodeled muscles fade along with the low-demand ones. A strength warning indicates a positive residual after saturating the available groups. Estimates that reach the assumed strength limits are especially uncertain. The warning refers only to the modeled capacities. Some anatomical structures are displayed without a corresponding actuator. Use for exploration only.

## Checks and reference points

Run `npm test` for floor contact, palm support, weight transfer, load conservation, a shoulder lever-arm calculation, left/right mirroring, saturation, angle sensitivity and unsupported stance checks. With the development server running, run `node check.mjs` for browser tests. Set `CHROMIUM_PATH` to a compatible executable or install the Playwright browser with `npx playwright install chromium`. The checks write screenshots to `test-results/`.

- [OpenSim static optimization](https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089619/How+Static+Optimization+Works) describes the general method. Kinetica uses a simplified independent-axis implementation. It does not run OpenSim.
- [Standing yoga biomechanics, Tables 1 and 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC8391656/) provides an external comparison. The default Warrior II simulation gives greater quadriceps demand on the lead side, consistent with the direction of the vastus lateralis EMG difference. It predicts extension at the rear knee where the study reports flexion. It also underestimates the contrast in knee extension demand between Chair and Warrior II. Results are sensitive to assumed contact forces and pose geometry. There is no quantitative validation against EMG.
- [EMG study of 16 yoga postures](https://pubmed.ncbi.nlm.nih.gov/37949547/) reports greater trunk flexor activity during Boat than Plank, with less activity in Downward Dog. The default rectus abdominis estimates have that ordering. The solver does not capture all the stabilizing activity seen in [other EMG comparisons](https://pubmed.ncbi.nlm.nih.gov/29122250/), including simultaneous abdominal oblique recruitment.
- [Review of shoulder moment arms](https://pubmed.ncbi.nlm.nih.gov/30411350/) supports including anterior and lateral deltoid contributions during abduction. It does not establish the torque capacities used here.

## Anatomy credit

[human-muscle-rig](https://github.com/robin38n/human-muscle-rig/releases/tag/v1.0.0) © 2026 Robin Neubauer, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adapted from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/), © The Database Center for Life Science licensed under CC Attribution 4.0 International. The included GLB and metadata are unmodified. Kinetica subdivides, poses and recolors the model at runtime. See the [original notice](public/rig/human-muscle-rig.NOTICE.md).
