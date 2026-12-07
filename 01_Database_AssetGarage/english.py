NOTES={
80:"A buggy leaves the ground on a coastal slope. Loose foreground stones, a middle-distance ramp and the bay form three depth layers. An open sea view can signal the cliff edge.",
90:"The vehicle crosses shallow water. Foreground stones, trees on the banks and spray mark the ford. Keep a continuous bank silhouette where reflections obscure the boundary.",
70:"Bare branches and mist frame a house as a landmark. The image supports an environment study, but provides limited evidence for a drivable route.",
173:"The gap in the bridge and the airborne car suggest a jump across the valley. Check landing visibility from the rider’s camera before using this in a city segment.",
20:"Sky reflections brighten the wet road. Fences converge in the distance, while the road edges provide a steadier guide than the highlights.",
448:"Figures and steel trusses share a depth axis. Repeating bridge sections divide the route into modules; connectivity beyond the frame remains unclear.",
134:"A dense pile of angular rocks frames the off-road vehicle. Useful for a debris kit, although the shot reveals little about the track ahead.",
483:"A tree breaks up the light façades. Arches and paving suggest entrances; the crown could serve as an intersection landmark.",
486:"Barrels clustered against the wall form a prop group. Its worn sign adds a landmark. Model the barrels separately from the wall lettering.",
192:"Autumn woodland and a timber house mark the outside of the track. The roof silhouette can retain the landmark’s identity in a simplified asset.",
266:"A waterfall and rock face give the foreground machine a scale reference. Mist lightens the background; the cliff can be divided into vertical modules.",
300:"The mountain and smoke column act as distant landmarks. A dirt track directs the eye to the base. Separate the playable ground, far terrain and effects.",
415:"Pale walls, palms and rocks frame the entrance. The dark doorway contrasts with the bright courtyard. Split the architecture, rocks and foliage into asset groups."}
STYLES={'菜单 / 宣传图形':'Menu / promotional graphic','漫画描线 / 高对比色块':'Comic outlines / bold colour blocks','卡通化 / 大色块':'Cartoon / broad colour blocks','写实车辆 / 街头图形':'Realistic cars / street graphics','写实竞速':'Realistic racing','科幻场景':'Science fiction','末世写实':'Post-apocalyptic realism','写实战场':'Realistic battlefield','待判读':'Unreviewed'}
def english_report(s,report,tax,tones):
    if s.get('report') and s['report'].get('language')=='en':return s['report']
    tags=s['tags'];idx=int(s['thumb'].split('/')[-1].split('.')[0]) if s.get('thumb') else -1
    if not tags:return dict(origin='Awaiting review',elements=[],style='Unreviewed',layout='Analyse this frame with the local vision model to index its elements.',evidence='',limits='No frame annotations yet.')
    if idx in NOTES:layout=NOTES[idx]
    elif '界面' in tags:layout='The interface or promotional layout gives limited evidence about playable routes.'
    elif '道路' in tags and '护栏' in tags:layout='Road and barriers separate the driving surface from its boundary. Examine the kerb, modular rails and visibility at the corner entry.'
    elif '道路' in tags and '树木' in tags:layout='Separate the road, shoulder and planting band. Check how foreground trees occlude the route.'
    elif '道路' in tags:layout='Use the road surface as a traversal layer. Adjacent frames are needed to establish turns and branches.'
    elif '建筑' in tags:layout='Split the building into shell, openings and props. Examine doors and gaps along walls as possible routes.'
    elif '岩石' in tags or '山体' in tags:layout='Rock forms can establish boundaries or a distant silhouette. Determine clearance against gameplay scale.'
    else:layout='Study the subject silhouette and nearby props. The wider route is ambiguous in this composition.'
    els=[tax.get(t,{}).get('en',t) for t in tags]
    ev='Visible elements: '+', '.join(els)+'.'
    if idx>=0:
        v=tones[idx];ev+=f" Thumbnail luminance span: {v['range']}/255. Upper and lower mean luminance: {v['upper']} and {v['lower']}."
    return dict(origin='Initial visual annotation / local interpretation',elements=els,layout=layout,style=STYLES.get(s['original_style'],'Frame analysis'),evidence=ev,palette=report.get('palette',[]),limits='One frame cannot establish hidden routes, collision geometry or real-world scale.')
