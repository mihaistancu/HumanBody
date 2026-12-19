// Fixed joint angles in degrees. The catalogue supplies no activation data.
const side=(s,fields)=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k+'_'+s,v]))
const pair=(builder,...args)=>({...builder('l',...args),...builder('r',...args)})
const arm=(s,flexion=0,abduction=-5,elbow=0,rotation=0,supination=-86,wrist=0,horizontal=0)=>side(s,{
  upper_arm:{flexion,abduction,rotation,horizontal},forearm:{flexion:elbow},
  radius:{supination},hand:{flexion:wrist}
})
const leg=(s,flexion=0,knee=0,abduction=0,rotation=0,ankle=0,inversion=0,twist=0)=>side(s,{
  thigh:{flexion,abduction,rotation},shin:{flexion:knee,rotation:twist},
  foot:{dorsiflexion:ankle,inversion}
})
const arms=(...a)=>pair(arm,...a),legs=(...a)=>pair(leg,...a)
const L=(...a)=>leg('l',...a),R=(...a)=>leg('r',...a)
const A=(...a)=>arm('l',...a),B=(...a)=>arm('r',...a)
const tilt=(flexion,side_bend=0)=>({root:{flexion,side_bend}})
const bend=(flexion=0,side_bend=0,rotation=0)=>({spine:{flexion,side_bend,rotation}})
const gaze=(flexion=0,rotation=0)=>({neck:{flexion,rotation}})
const toes=extension=>({toes_l:{extension},toes_r:{extension}})
const tall=arms(172,6,0,0,-94)
const wings=arms(0,79,0,-14,-80)
const prayer={...arms(20,21,112,-39,-86,-50,14),hand_l:{flexion:-50,deviation:-25},hand_r:{flexion:-50,deviation:-25}}
const hanging=arms()
// The hand mesh is curled in its rest pose. Extend the knuckles individually
// so the heel, metacarpals and fingertips meet the same plane under load.
const flatHands=pair(s=>side(s,{
  thumb_01:{flexion:4},index_01:{flexion:4},middle_01:{flexion:-6},
  ring_01:{flexion:-13},little_01:{flexion:-10}
}))
const point=legs(0,0,0,0,-45)
const palm=(f,e=0,w=-92)=>arms(f,4,e,-30,-146,w)
const lap=arms(11,10,75,-33,-65)
const kneel={...legs(0,90,7,0,-45),...hanging}
const rest={...tilt(-90),...arms(0,10,0,0,-10),...legs(0,0,7,10,-18)}
const prone={...tilt(90),...point,...arms(0,2,0,0,-162)}
const table={...tilt(90),...legs(90,90,6,0,-47),...palm(90),...gaze(-12)}
// Plank and Upward-Facing Dog use the same hand spacing. Match the
// wrist and body angles to the visible toe pads with the fingers open.
const plank={...tilt(73.65),...legs(0,0,0,-25,-10),...toes(79),...arms(69,5.1,0,-30,-146,-93.5),...flatHands}
const dog={...tilt(130),...palm(150,0,-69),...legs(100,0,0,-10,5,7),...toes(50)}
const bridge={...tilt(-113),...gaze(47),...arms(-33,0,0,0,-165),...legs(1,113,0,7,2)}
const lowLunge={...L(83,90,7,6,9),...R(-10,80,4,0,-42),...tall}
const lunge={...L(67,82,6,7,14),...R(-53,2,7,-4,-30),...toes(68)}
const pyramid={...L(29,0,6,0,-22),...R(-27,0,6,-18,27)}
const split={...tilt(28),...bend(-28),...L(118,0,1,0,-40),...R(-62,0,1,0,-40),...arms(11,10,8)}
const triangle={...legs(0,0,39,0,0,32),...L(20,0,39,60,22,18),...wings}
const warrior3={...tilt(90),...L(97,0,-5,0,-7),...R(0,0,0,0,-35),...tall}
const halfMoon={...tilt(0,87),...bend(0,45),...L(3,0,89,0,-10),...R(0,0,0,0,0,0),...wings,...A(0,110)}
// A narrow twist and a wide squat need different hip rotations to keep
// the shins above separate feet as the knees bend.
const garland={pelvis:{flexion:15},...legs(99,118,28,5,35,8,-20),...bend(16),...prayer}
const rope={pelvis:{flexion:15},...legs(99,118,0,8,35,-1,-30),...bend(32,0,45),...A(-26,12,105),...B(61,1,92,-51)}
const handstand={...tilt(183),...arms(172,6,0,-3,-160,-93),...point}
const balance={...tilt(97),...palm(-11,106),...gaze(-28),...point}
const open=legs(90,0,59)
const forearms=arms(83,0,88,0,-165)
const front='Front',sideView='Profile',oblique='Three-quarter',above='Elevated'

export function buildLibrary(original){
  const catalog={},poses={}
  let group,defaultView
  function section(title,angle=oblique){group=title;defaultView=angle}
  function add(name,sanskrit,angles,view=defaultView,aliases=''){
    poses[name]=angles
    catalog[name]={group,sanskrit,view,aliases}
  }
  section('Standing',front)
  add('Mountain','Tadasana',original.Mountain,front,'neutral standing')
  add('Upward Salute','Urdhva Hastasana',tall)
  add('Standing Prayer','Pranamasana',prayer)
  add('Standing Side Bend','Indudalasana',{...tall,...bend(0,31)})
  add('Standing Backbend','Anuvittasana',{...tall,...bend(-29),...gaze(-34)},sideView)
  add('Star','Utthita Tadasana',original.Star)
  add('Warrior I','Virabhadrasana I',{...tall,...L(58,79,8,5,18),...R(-45,0,14,-30,29,18),...gaze(-12)},oblique,'warrior 1 warrior one')
  add('Warrior II','Virabhadrasana II',original['Warrior II'],front,'warrior 2 warrior two')
  add('Reverse Warrior','Viparita Virabhadrasana',{...bend(-8,-28),...gaze(-23,32),...L(48,75,68,44,0,0,-17),...R(-10,0,51,-12,14,35),...A(0,154),...B(0,33)},front,'peaceful warrior')
  add('Humble Warrior','Baddha Virabhadrasana',{...lunge,...bend(84),...arms(-73,-12),...gaze(28)},oblique)
  add('Chair','Utkatasana',original.Chair,oblique)
  add('Revolved Chair','Parivrtta Utkatasana',{...original.Chair,...prayer,...bend(40,6,48)},oblique,'twisted chair')
  add('Goddess','Utkata Konasana',{...legs(28,66,41,57,20,7,-8),...arms(0,79,90,84)},front)
  add('Garland','Malasana',garland,oblique,'yoga squat')
  add('Rope','Pasasana',rope,oblique,'noose')
  add('Forward fold','Uttanasana',original['Forward fold'],sideView,'standing forward bend standing forward fold')
  add('Big Toe','Padangusthasana',{...original['Forward fold'],...bend(46),...arms(132,1,22)},sideView)
  add('Half Forward Bend','Ardha Uttanasana',{...tilt(79),...legs(90,4),...arms(76,0),...gaze(-14)},sideView,'standing half forward bend half lift')
  add('Wide-Legged Forward Bend','Prasarita Padottanasana',{...tilt(87),...legs(90,0,39,0,0,34),...bend(47),...arms(154,1,20)},oblique)
  add('Extended Triangle','Utthita Trikonasana',{...triangle,...tilt(0,33),...L(20,0,77,60,25,8),...R(0,0,7,0,0,32),...bend(0,33),...gaze(0,-55)})
  add('Revolved Triangle','Parivrtta Trikonasana',{...pyramid,...bend(84,0,49),...wings,...gaze(0,44)},oblique)
  add('Extended Side Angle','Utthita Parsvakonasana',{...bend(12,44),...gaze(-15,-32),...L(48,75,68,44,0,0,-17),...R(-10,0,51,-12,14,35),...A(-1,32,87,2,-86,0,-1),...B(10,158)})
  add('Revolved Side Angle','Parivrtta Parsvakonasana',{...lunge,...bend(72,10,49),...wings,...gaze(-17,41)},oblique)
  add('Pyramid','Parsvottanasana',{...pyramid,...bend(89),...arms(89,2),...gaze(32)},sideView,'intense side stretch')
  add('High Lunge','Utthita Ashwa Sanchalanasana',{...lunge,...bend(74),...arms(72,9)},oblique,"runner's lunge")
  add('Crescent Lunge','Ashta Chandrasana',{...lunge,...tall,...bend(-9)},sideView,'high lunge crescent variation')
  add('Low Lunge','Anjaneyasana',lowLunge,sideView)
  add('Side Lunge','Skandasana',{...L(62,116,26,54,30),...R(7,3,60,4,0,26),...prayer,...bend(24)})
  section('Standing balances')
  // The raised foot follows the inside of the standing thigh, toes down.
  add('Tree','Vrksasana',{...L(0,0,-6),...R(49,148,67,56,-26,-14,4),...prayer},front,'vrikshasana')
  add('Warrior III','Virabhadrasana III',warrior3,sideView,'warrior 3 warrior three')
  add('Airplane','Dekasana',{...warrior3,...wings})
  add('Half Moon','Ardha Chandrasana',halfMoon,front)
  add('Revolved Half Moon','Parivrtta Ardha Chandrasana',{...warrior3,...wings,...bend(0,0,48)})
  add('Dancer','Natarajasana',{...tilt(39),...gaze(-23),...L(43,0,-4),...R(-58,104,8,6,-31),...A(155,1),...B(-72,-16,-2,-1,-86,1,-1)},sideView,'lord of the dance')
  add('Eagle','Garudasana',{...bend(11),...L(18,34,-3,0,15),...R(65,86,-15,14,-27),...A(74,-19,101,-12,-86,-3),...B(72,-17,101,-22)},front)
  add('Standing Split','Urdhva Prasarita Eka Padasana',{...tilt(110),...bend(32),...L(112),...R(-44,0,0,0,-41),...A(162,4),...B(165,5,0,0,-86,0,-1)},sideView)
  add('Extended Hand to Big Toe','Utthita Hasta Padangusthasana',{...L(4,0,-5),...R(101,0,15,7),...A(0,73),...B(66,6)})
  add('One-Legged Mountain','Eka Pada Tadasana',{...L(5,0,-5),...R(91,92),...tall})
  add('Standing Figure Four','Eka Pada Utkatasana',{...L(32,49,-6,0,20),...R(78,116,29,60),...prayer,...bend(15)})
  section('Kneeling & all fours',sideView)
  add('Tabletop','Bharmanasana',table)
  add('Cat','Marjaryasana',{...table,...tilt(70),...bend(36),...legs(76,90,6,0,-47),...palm(118),...gaze(44)})
  add('Cow','Bitilasana',{...table,...tilt(103),...bend(-31),...legs(103,90,6,0,-47),...palm(75),...gaze(-48)})
  add('Bird Dog','Dandayamana Bharmanasana',{...tilt(90),...gaze(-12),...L(90,90,6,0,-47),...R(0,0,0,0,-25),...A(172,7,0,0,-86,0,-2),...B(90,4,0,-30,-146,-92)},oblique)
  add('Child’s Pose','Balasana',{...tilt(67),...bend(38),...gaze(-4),...legs(124,148,19,0,-44),...arms(164,4,0,0,-159,0,-5)},sideView,'child resting child')
  add('Extended Puppy','Uttana Shishosana',{...tilt(124),...bend(-14),...gaze(-12),...legs(122,90,10,0,-48),...arms(168,6,0,0,-161,0,-3)},sideView,'puppy')
  add('Camel','Ustrasana',{...tilt(-22),...bend(-40),...gaze(-42),...legs(-22,91.3,7,0,-60),...arms(-46,-4,0,1)})
  add('Gate','Parighasana',{...bend(0,36),...L(0,0,60,7,0,35),...R(0,90,7,0,-45),...A(10,28,3,2,-86,0,4),...B(0,154)},front)
  add('Thunderbolt','Vajrasana',{...legs(56.25,148,1,-1,-60),...arms(16,5,39)})
  add('Lizard','Utthan Pristhasana',{...L(142,94,34,8,10),...palm(90),...tilt(51),...R(19,60,6,0,-45),...bend(47)})
  add('Half Splits','Ardha Hanumanasana',{...kneel,...L(60,0,3,0,16),...bend(60),...arms(69,6)})
  add('Thread the Needle','Parsva Balasana',{...tilt(101),...bend(15,0,-41),...gaze(-12),...legs(101,90,6,0,-47),...A(99,20,0,0,-20,0,64),...B(152,-2,0,1,-86,0,-1)},oblique)
  section('Seated')
  add('Easy Pose','Sukhasana',{...L(122,132,34,60,-35,5,23),...R(120,120,36,60,-35,5,23),...lap},front,'easy cross legged')
  add('Lotus','Padmasana',{...L(133,136,51,60,-60,35,-5),...R(127,148,49,58,-60,35,-8),...lap},front)
  add('Half Lotus','Ardha Padmasana',{...L(131,142,34,60,-20,7,37),...R(121,126,34,60,-35,5,23),...A(14,10,78,-31,-65),...B(11,10,75,-33,-65)},front)
  add('Staff','Dandasana',{...legs(90,0,4),...arms(-1,3,0,1,-167,-80)})
  add('Bound Angle','Baddha Konasana',{...L(107,148,62,60,13,35,-30),...R(107,148,62,60,14,35,-30),...arms(36,0,25,-25,-86,0,-1)},front,'butterfly cobbler')
  add('Boat','Paripurna Navasana',{...tilt(-36),...legs(102,0,2,0,-29),...arms(54,0)},sideView,'full boat')
  add('Half Boat','Ardha Navasana',{...tilt(-44),...legs(98,49,3),...arms(46,0)},sideView)
  add('Hero','Virasana',{...legs(63,148,8,-16,-45,0,1),...arms(16,5,39)})
  add('Heron','Krounchasana',{...L(119,3,6),...R(116,148,33,60,-47,1),...arms(72,-11,31)})
  add('Seated Forward Bend','Paschimottanasana',{...tilt(36),...bend(32),...legs(125,0,17,12),...arms(144,-8)},sideView,'seated forward fold')
  add('Wide-Angle Seated Forward Bend','Upavistha Konasana',{...open,...tilt(44),...legs(134,0,59),...bend(34),...arms(140,12)},above)
  add('Head to Knee','Janu Sirsasana',{...tilt(27),...bend(32),...L(115,0,12),...R(147,131,38,60,-20,4,30),...arms(124,-6,0,-18)})
  add('Revolved Head to Knee','Parivrtta Janu Sirsasana',{...bend(19,15,-27),...L(90,0,59),...R(128,142,36,60),...A(7,55,6,0,-86,0,1),...B(9,158)},front)
  add('Fire Log','Agnistambhasana',{...lap,...legs(119,101,44,60,-2,0,30)},front,'double pigeon')
  add('Cow Face','Gomukhasana',{...tilt(-1),...L(121,126,24,48,-23,0,-10),...R(125,144,26,55,-23,0,-5),...A(165,5,138,0,-86,0,-1),...B(-44,10,107,-81,-86,5,5)},front)
  add('Half Lord of the Fishes','Ardha Matsyendrasana',{...bend(5,0,45),...gaze(0,30),...L(139,106,28,8,-1,1),...R(125,126,34,60,-35,5,23),...A(-26,14),...B(32,3,94,-37)})
  add('Bharadvaja’s Twist','Bharadvajasana I',{...bend(1,0,-43),...gaze(0,-34),...L(132,145,24,60,-1),...R(118,132,28,60,-48,1),...A(24,6,72,-50),...B(-29,7)})
  add('Marichi I','Marichyasana I',{...bend(40),...L(139,114,33,6),...R(90,0,4),...A(-29,20,81,-63,-86,2,5),...B(2,13,97,-39,-86,0,-6)},oblique,'sage marichi i')
  add('Marichi III','Marichyasana III',{...bend(5,0,47),...gaze(0,34),...L(139,113,28,4),...R(90,0,4),...A(-20),...B(31,8,96)},oblique,'marichis twist')
  add('Monkey','Hanumanasana',split,sideView,'front splits')
  add('Pigeon Stretch','Eka Pada Kapotasana',{...tilt(23),...bend(-27),...L(135,110,24,60,-35,7,27),...R(-61,2,6,0,-54),...arms(0,8,0,0,-155,-70)},oblique,'half pigeon')
  add('Sleeping Pigeon','Adho Mukha Kapotasana',{...tilt(28),...bend(66),...L(145,115,37,60,-35,7,27),...R(-61,2,6,0,-54),...arms(152,-2,0,0,-86,0,-1)},sideView)
  add('One-Legged King Pigeon','Eka Pada Rajakapotasana',{...tilt(28),...bend(-60),...gaze(-48),...L(144,110,29,60,-35,7,27),...R(-65,97,7,0,-48),...A(172,8,113,1),...B(174,8,113,-6,-86,0,-5)},sideView)
  add('One-Legged King Pigeon II','Eka Pada Rajakapotasana II',{...tilt(-12),...bend(-60),...gaze(-48),...L(98,92,8,0,5),...R(-65,85,6,0,-48),...A(172,8,103,1),...B(167,5,103,3,-86,0,-13)},sideView)
  add('Pigeon','Kapotasana',{...tilt(-60),...bend(-45),...gaze(-57),...legs(-53,92,7,0,-52),...arms(171,8,88)},sideView)
  section('Planks & arm balances',sideView)
  add('Plank','Phalakasana',plank,sideView,'high plank kumbhakasana')
  add('Four-Limbed Staff','Chaturanga Dandasana',{...tilt(84),...legs(0,0,0,-25),...arms(-4,6,93,-29,-146,-92),...toes(69)},sideView,'low plank')
  add('Dolphin Plank','Makara Adho Mukha Svanasana',{...tilt(82),...legs(0,0,0,-25),...toes(69),...forearms},sideView,'forearm plank')
  add('Side Plank','Vasisthasana',{...tilt(0,73),...wings,...A(0,104,0,0,-90,-86),...legs(0,0,1)},front)
  add('Upward Plank','Purvottanasana',{...tilt(-68),...arms(-67,2,0,0,-160,-75),...gaze(-27),...point},sideView,'reverse plank')
  add('Reverse Tabletop','Ardha Purvottanasana',{...tilt(-86),...legs(0,91,9),...arms(-87,0,0,0,-159,-85)},sideView)
  add('Downward-Facing Dog','Adho Mukha Svanasana',dog,sideView,'down dog downward dog downdog')
  add('Three-Legged Dog','Eka Pada Adho Mukha Svanasana',{...dog,...L(-14,0,0,0,-42)},sideView,'three legged downward dog')
  add('Dolphin','Ardha Pincha Mayurasana',{...dog,...tilt(143),...arms(143,1,86,0,-164)},sideView)
  add('Crow','Bakasana',{...tilt(87),...bend(20),...gaze(-49),...legs(149,144,33,8,-35),...arms(58,2,40,-34,-146,-105,-6)},oblique,'crane kakasana')
  // Tuck the legs to the side and turn the pelvis against the thorax.
  add('Side Crow','Parsva Bakasana',{root:{flexion:100,rotation:-30},...bend(52,27,32),...gaze(-49),
    ...L(106,138,4,10,-35),...R(110,138,0,-8,-35),...A(132,-32,36,-14,-146,-109,-20),...B(99,-9,54,-9,-146,-109,-26)},oblique,'side crane')
  // Level palms under the center of mass, with the seat and crossed feet lifted.
  add('Scale','Tolasana',{...tilt(-9),...bend(90),...gaze(-26),...L(107,106,16,60,8,34,-20),...R(107,128,16,60,8,35,-30),...arms(53,36,15,-50,-101,-106,23),...flatHands},front)
  add('Peacock','Mayurasana',{...tilt(86),...gaze(-36),...legs(-9,0,0,0,-45),...arms(32,-28,23,16,-38,-60,-18),...bend(17)})
  add('Firefly','Tittibhasana',{...tilt(0),...bend(58),...legs(130,0,45,12,-36),...arms(56,0,3,-30,-146,-92,3)},oblique)
  add('Shoulder-Pressing Pose','Bhujapidasana',{...bend(79),...L(120,115,29,60,-39,2,1),...R(117,119,29,51,-38),...arms(40,11,22,-25,-145,-105,0),root:{flexion:-19},neck:{flexion:-25}},front)
  add('Eight-Angle','Astavakrasana',{root:{flexion:11,rotation:16,side_bend:2},...bend(59,-28,-37),...gaze(-28),
    ...L(123,10,11,58,-42),...R(110,1,-14,29,-41,0,9),...A(16,34,27,-32,-151,-105,30),...B(47,24,21,-26,-146,-95,23)},oblique)
  add('Sage Koundinya I','Eka Pada Koundinyasana I',{root:{flexion:62.2,rotation:54.3,side_bend:2.4},...bend(51.8,-15.7,-41.3),...gaze(-47.4,-9.6),
    ...L(11,0,25,55,-42),...R(112,0,-21,31,-41,0,-4),...A(68.3,14.5,10.1,-81.3,-152,-108,7.8),...B(29.3,38,54.1,-12.9,-137,-112,24.8),
    hand_l:{flexion:-108,deviation:-21},hand_r:{flexion:-112,deviation:-21}},oblique,'koundinyanasana i')
  add('Sage Koundinya II','Eka Pada Koundinyasana II',{root:{flexion:77.6,rotation:20.7,side_bend:6.7},...bend(10.1,32.1,-4.6),...gaze(-28,.5),
    ...L(148,4,53,12,-43,2),...R(0,7,-10,2,-40,1),...A(21,40.3,12.9,-70.9,-161,-110,40.6),...B(8.3,20.8,46.9,-6,-147,-111,-4.1),
    hand_l:{flexion:-110,deviation:-12},hand_r:{flexion:-111,deviation:-8}},oblique,'flying splits koundinyanasana ii')
  section('Backbends & prone',sideView)
  add('Cobra','Bhujangasana',{...tilt(76),...bend(-40),...gaze(-28),...legs(-14,0,5,0,-47),...arms(-23,5,81,-25,-146,-69,-1)})
  add('Sphinx','Salamba Bhujangasana',{...prone,...tilt(80),...legs(-10,0,6,0,-44),...bend(-28),...gaze(-37),...arms(43,3,95,0,-165)})
  add('Upward-Facing Dog','Urdhva Mukha Svanasana',{...tilt(64.02),...toes(6),...legs(-20,0,6,0,-60),...bend(-42),...gaze(-27),...palm(12,1,-97),...flatHands},sideView,'up dog upward dog updog')
  add('Bow','Dhanurasana',{...tilt(97),...bend(-50),...gaze(-29),...legs(-40,101,5,-12,-32),...arms(-91,-11,-3)})
  add('Half Frog','Ardha Bhekasana',{...tilt(90),...bend(-26),...gaze(-30),...L(0,140,11,0,-40),...R(0,0,0,0,-45),...A(-87,-8,8,-35,-86,24),...B(51,4,91,0,-167)})
  add('Locust','Salabhasana',{...prone,...tilt(112),...bend(-57),...legs(-16,0,5,0,-47),...arms(-25,86,0,-14)})
  add('Crocodile','Makarasana',{...tilt(90),...gaze(-6,55),...legs(0,0,0,0,-45),...A(112,40,113,-33,-132),...B(114,38,112,-32,-132)},above)
  add('Bridge','Setu Bandha Sarvangasana',bridge)
  add('One-Legged Bridge','Eka Pada Setu Bandha Sarvangasana',{...bridge,...L(67,0,0,0,-34)})
  add('Wheel','Urdhva Dhanurasana',{...tilt(-86),...bend(-45),...gaze(-35),...legs(-59,80,6,0,35,11),...arms(180,9,29,-30,-150,-100)},sideView,'upward bow chakrasana')
  add('Upward Facing Two-Foot Staff','Dwi Pada Viparita Dandasana',{...tilt(-118),...bend(-39),...gaze(-35),...legs(-55,57,7,0,-34),...arms(165,6,112)})
  add('Wild Thing','Camatkarasana',{...tilt(-60,31),...bend(-26,6,31),...A(-89,12,0,0,-165,-84,22),...B(171,16),...L(0,0,17),...R(13,91,31)},oblique)
  section('Reclining & restorative',above)
  add('Corpse','Savasana',rest,above,'shavasana relaxation')
  add('Reclining Bound Angle','Supta Baddha Konasana',{...tilt(-90),...legs(38,113,60,60,-11,11,27),...arms(9,11,0,0,-10)})
  add('Reclining Hand to Big Toe','Supta Padangusthasana',{...rest,...L(108,0,11),...A(74,7)},sideView)
  add('Reclining Hero','Supta Virasana',{...tilt(-90),...legs(-19,148,14,-35,-46,0,1),...arms(172,6,0,0,-94)},sideView)
  add('Happy Baby','Ananda Balasana',{...tilt(-90),...legs(142,72,30,25),...arms(60,22,4)},oblique)
  add('Knees to Chest','Apanasana',{...tilt(-90),...legs(120,143,8),...A(36,14,117,-44,-86,-1),...B(30,19,107,-52,-86,1)},sideView,'wind relieving')
  add('Supine Twist','Supta Matsyendrasana',{...rest,...wings,...legs(82,88,0),...bend(0,0,-41),...gaze(0,-38),...tilt(-90),pelvis:{rotation:41}})
  add('Fish','Matsyasana',{...rest,...tilt(-66),...legs(24,0,2,0,-24),...bend(-29),...gaze(-45),...arms(-49,1,51)},sideView)
  add('Legs Up the Wall','Viparita Karani',{...rest,...legs(90,0,1)},sideView)
  add('Side-Reclining Leg Lift','Anantasana',{...tilt(0,90),...L(),...R(0,0,81),...A(9,158,119,2,-86,0,1),...B(0,68)},front)
  section('Inversions',sideView)
  add('Handstand','Adho Mukha Vrksasana',handstand,oblique)
  add('Supported Headstand','Salamba Sirsasana',{...tilt(180),...gaze(4),...arms(176,4,92,0,-83),...point},oblique,'headstand shirshasana')
  add('Feathered Peacock','Pincha Mayurasana',{...tilt(179),...legs(0,0,0,0,-45),...arms(169,6,92,1,-162,0,-2)},sideView,'forearm stand')
  add('Supported Shoulderstand','Salamba Sarvangasana',{...tilt(-194),...bend(76),...gaze(38),...legs(13,0,0,0,-45),...arms(-36,-5,71,-28,-142,8,-1)},sideView,'shoulder stand')
  add('Plow','Halasana',{...tilt(-168),...bend(44),...gaze(59),...L(117,0,6,0,-27),...R(117,0,8,-5,-27),...arms(-47,6,1,0,-165)},sideView,'plough')
  add('Scorpion','Vrschikasana',{...tilt(212),...bend(-33),...arms(159,4,90,0,-156),...legs(-26,111,6,0,-48),...gaze(-42)})
  section('Other exercises')
  for(const name of ['Squat','Biceps curl','T-pose'])add(name,'',original[name],name==='T-pose'?front:oblique)
  return {poses,catalog}
}

// Transfer positions, in degrees. The deep squat brings both feet and the
// seat together at floor height. From there the knees can open for a bind.
export const transfers={
  narrowPlank:{...tilt(72),...palm(69),...legs(0,0,0,-25),...toes(69)},
  // Uncross one leg at a time while the other limb clears the arms.
  unfold:{...tilt(-27),...bend(7),...L(134,115,56,49,-41,0,-3),...R(127,69,26,57,-12,0,1),...A(113,61,0,0,-160),...B(76,20,0,0,-160)},
  unbind:{...tilt(-6),...bend(16),...L(134,105,44,51,-4,0,19),...R(109,118,40,34,-37,0,16),...A(80,12,0,0,-160),...B(12,89,0,0,-160)},
  reach:{...tilt(-1),...L(121,126,24,48,-23,0,-10),...R(110,144,26,55,-23,0,-5),...A(165,20,138,0,-86,0,-1),...B(-44,25,107,-81,-86,5,5)},
  squat:{...tilt(10),...bend(69),...legs(148,148,42,33,2,0,-30),...arms(135,3,0,0,-160)},
  sit:{...tilt(-20),...bend(20),...legs(106,95,15,12),...arms(90,8,0,0,-160)},
  open:{...tilt(-18),...bend(20),...legs(115,90,34,32,0,0,-14),...arms(110,4,0,0,-160)}
}
