// Each entry leads back to a position from which the pose is reachable.
// The reverse traversal releases a bind. These are waypoints only. The
// solver still computes the limb paths and contact forces for the load.
export const approach={
  'Wide-Legged Forward Bend':'Mountain',
  'Monkey':'Sleeping Pigeon',
  'Half Frog':'Sphinx',
  'High Lunge':'Crescent Lunge',
  'Side-Reclining Leg Lift':'Corpse',
  'Side Plank':'Side-Reclining Leg Lift',
  'Locust':'Sphinx',
  'Low Lunge':'Child’s Pose',
  'Thunderbolt':'Tabletop',
  'Half Lord of the Fishes':'Half Boat',
  'Eight-Angle':'Half Boat',
  'Tabletop':'Downward-Facing Dog',
  'Child’s Pose':'Tabletop',
  'Bird Dog':'Tabletop',
  'Cat':'Tabletop',
  'Cow':'Tabletop',
  'Extended Puppy':'Tabletop',
  'Thread the Needle':'Child’s Pose',
  'Lizard':'Tabletop',
  'Half Splits':'Low Lunge',
  'Gate':'Thunderbolt',
  'Hero':'Thunderbolt',
  'Camel':'Thunderbolt',
  'Pigeon':'Thunderbolt',
  'Staff':'Half Boat',
  'Seated Forward Bend':'Head to Knee',
  'Wide-Angle Seated Forward Bend':'Head to Knee',
  'Revolved Head to Knee':'Easy Pose',
  'Bound Angle':'Half Boat',
  'Fire Log':'Half Boat',
  'Cow Face':'Easy Pose',
  'Marichi I':'Head to Knee',
  'One-Legged King Pigeon II':'One-Legged King Pigeon',
  'One-Legged King Pigeon':'Low Lunge',
  'Sleeping Pigeon':'One-Legged King Pigeon',
  'Pigeon Stretch':'Sleeping Pigeon',
  'Handstand':'Downward-Facing Dog',
  'Plank':'Downward-Facing Dog',
  'Dolphin Plank':'Plank',
  'Crow':'Downward-Facing Dog',
  'Side Crow':'Crow',
  'Shoulder-Pressing Pose':'Firefly',
  'Sage Koundinya I':'Side Crow',
  'Sage Koundinya II':'Plank',
  'Cobra':'Plank',
  'Sphinx':'Dolphin Plank',
  'Upward-Facing Dog':'Plank',
  'Crocodile':'Dolphin Plank',
  'Bow':'Locust',
  'Upward Plank':'Staff',
  'Reverse Tabletop':'Upward Plank',
  'Wild Thing':'Reverse Tabletop',
  'Corpse':'Legs Up the Wall',
  'Fish':'Corpse',
  'Reclining Bound Angle':'Corpse',
  'Reclining Hand to Big Toe':'Corpse',
  'Happy Baby':'Corpse',
  'Knees to Chest':'Corpse',
  'Supine Twist':'Corpse',
  'Legs Up the Wall':'Half Boat',
  'Bridge':'Happy Baby',
  'One-Legged Bridge':'Bridge',
  'Wheel':'Bridge',
  'Upward Facing Two-Foot Staff':'Wheel',
  'Reclining Hero':'Wheel',
  'Supported Headstand':'Feathered Peacock',
  'Supported Shoulderstand':'Legs Up the Wall',
  'Plow':'Legs Up the Wall'
}

// For these changes start by solving directly against the shared floor
// contacts. For other poses start by planning a whole-body release.
export const sharedSupport=new Set([
  'Humble Warrior','Revolved Side Angle','Crescent Lunge','High Lunge',
  'Tabletop','Child’s Pose','Bird Dog','Hero','Camel',
  'Seated Forward Bend','Wide-Angle Seated Forward Bend','Fire Log',
  'Upward-Facing Dog','Happy Baby',
  'Supine Twist','Reclining Hand to Big Toe',
  'Supported Headstand'
])

function chain(name){
  const stops=[name]
  while(name!=='Mountain'){
    name=approach[name]||'Mountain'
    if(stops.includes(name))throw new Error('Loop in pose approaches')
    stops.push(name)
  }
  return stops
}

export function waypoints(from,to){
  const a=chain(from),b=chain(to)
  const common=a.find(name=>b.includes(name))
  return [...a.slice(0,a.indexOf(common)),common,...b.slice(0,b.indexOf(common)).reverse()]
}
