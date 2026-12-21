"""Reference-led Nimo model. Run in Blender in background to rebuild GLB and renders."""
import bpy, bmesh, math, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,pi,sqrt
dst=Path(sys.argv[-1]) if "--" in sys.argv else Path(__file__).resolve().parents[1] / "public/models/world-005"
dst.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
def lin(n): return n/12.92 if n < .04045 else ((n+.055)/1.055)**2.4
def mat(n,h,e=0):
 m=bpy.data.materials.new(n); m.use_nodes=True
 c=[lin(int(h[i:i+2],16)/255) for i in (0,2,4)]+[1]
 p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=c; p.inputs['Roughness'].default_value=.87
 p.inputs['Emission Color'].default_value=c; p.inputs['Emission Strength'].default_value=e
 m.diffuse_color=c;return m
cream=mat('Golden onion skin','efd28e'); plum=mat('Plum fabric','543450')
dark=mat('Dark plum seam','302032'); trim=mat('Soft plum piping','876184')
glass=mat('Smoked visor','281b2c'); gold=mat('Warm golden eyes','ffdc7f',.52)
green=mat('Stem green','789b3c'); leaf=mat('Spring green','afc957'); vein=mat('Leaf vein','86a346')
def empty(n,pos=(0,0,0),parent=None):
 o=bpy.data.objects.new(n,None);bpy.context.collection.objects.link(o);o.parent=parent;o.location=pos;return o
root=empty('Nimo');shell=empty('Shell',parent=root)
def surf(n,m,V,F,parent=shell):
 me=bpy.data.meshes.new(n);me.from_pydata(V,[],F); bm=bmesh.new();bm.from_mesh(me);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(me);bm.free();me.update();o=bpy.data.objects.new(n,me);bpy.context.collection.objects.link(o);o.parent=parent
 o.data.materials.append(m)
 for p in me.polygons:p.use_smooth=True
 return o
def tubes(n,points,r,m,parent=shell):
 # Mesh tubes keep the file self-contained and retain smooth normals.
 V=[];F=[];k=8
 for i,p in enumerate(points):
  q=Vector(p);d=(Vector(points[min(i+1,len(points)-1)])-Vector(points[max(0,i-1)])).normalized()
  axis=Vector((1,0,0)) if abs(d.x)<.85 else Vector((0,1,0))
  a=d.cross(axis).normalized();b=d.cross(a).normalized()
  for j in range(k):
   t=j*2*pi/k; V.append(q+r*(a*cos(t)+b*sin(t)))
 for i in range(len(points)-1):
  for j in range(k):F.append((i*k+j,i*k+(j+1)%k,(i+1)*k+(j+1)%k,(i+1)*k+j))
 F.extend([tuple(reversed(range(k))),tuple(range((len(points)-1)*k,len(points)*k))])
 return surf(n,m,V,F,parent)
def ball(n,pos,dims,m,parent=shell):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=10)
 o=bpy.context.object;o.name=n;o.parent=parent;o.location=pos;o.scale=dims;o.data.materials.append(m)
 for f in o.data.polygons:f.use_smooth=True
 return o
def capsule(n,pa,pb,r,m,parent=shell,depth=1):
 a,b=Vector(pa),Vector(pb);d=b-a;o=ball(n,(a+b)/2,(r,r*depth,d.length/2+r*.65),m,parent)
 o.rotation_mode='QUATERNION';o.rotation_quaternion=d.to_track_quat('Z','Y');return o
# The profile is broad low down, then drawn into a small, irregular onion neck.
profile=[(.25,.002),(.26,.13),(.30,.23),(.37,.307),(.46,.352),(.57,.365),(.68,.347),(.78,.311),(.88,.253),(.96,.184),(1.035,.120),(1.10,.078),(1.157,.058),(1.178,.044),(1.184,.008)]
def radius(z):
 for i in range(len(profile)-1):
  za,ra=profile[i];zb,rb=profile[i+1]
  if za<=z<=zb:
   w=(z-za)/(zb-za);ma=(rb-profile[max(0,i-1)][1])/(zb-profile[max(0,i-1)][0]);mb=(profile[min(i+2,len(profile)-1)][1]-ra)/(profile[min(i+2,len(profile)-1)][0]-za)
   return (2*w**3-3*w*w+1)*ra+(w**3-2*w*w+w)*(zb-za)*ma+(-2*w**3+3*w*w)*rb+(w**3-w*w)*(zb-za)*mb
 return .005
def body(z,a):
 r=radius(z);lobes=1+.019*cos(7*a+.38*z)
 return r*lobes*cos(a),r*.982*lobes*sin(a),z+.023*cos(2*a)*max(0,(z-1.10)/.084)
N=48; H=36; bv=[body(.25+(.934*i/(H-1)),2*pi*j/N) for i in range(H) for j in range(N)]
bf=[(i*N+j,i*N+(j+1)%N,(i+1)*N+(j+1)%N,(i+1)*N+j) for i in range(H-1) for j in range(N)]
bf.extend([tuple(reversed(range(N))),tuple(range((H-1)*N,H*N))])
o=surf('Outer shell',cream,bv,bf)
# Skin grooves as subtle vertex tint; no external textures.
attr=o.data.color_attributes.new(name='Onion skin',type='FLOAT_COLOR',domain='POINT')
for i,(_,_,z) in enumerate(bv):
 a=2*pi*(i%N)/N;g=.90+.10*(.5+.5*sin(7*a+.38*z))-.10*(max(0,.55-z)/.30)**2-.04*(max(0,z-1.10)/.10)
 attr.data[i].color=(g,min(1,g*1.015),max(.5,g*.925),1)
o.data.color_attributes.active_color=attr
# Fitted belt: actual geometry all the way around, not a stripe painted onto the body.
def belt(n,za,zb,depth,m):
 V=[]
 for zz,off in [(za+.007,0),(za,depth*.65),(za+.008,depth),(zb-.008,depth),(zb,depth*.65),(zb-.007,0)]:
  for j in range(N):
   a=2*pi*j/N;z=zz;x,y,_=body(z,a);V.append((x+off*cos(a),y+off*sin(a),z))
 F=[(i*N+j,i*N+(j+1)%N,((i+1)%6)*N+(j+1)%N,((i+1)%6)*N+j) for i in range(6) for j in range(N)]
 return surf(n,m,V,F)
belt('Continuous visor strap',.684,.772,.022,plum)
# Bowed goggle layers with a small bridge notch rather than a flat rectangle.
def goggles(n,w,h,outer,depth,m,zc=.728,xc=0,back=False,notch=True):
 V=[];M=48
 for scale,y in [(.90,outer-depth),(1,outer-depth*.70),(1,outer-depth*.27),(.93,outer),(.55,outer+.003),(.014,outer+.005)]:
  for j in range(M):
   a=2*pi*j/M;c=cos(a);s=sin(a)
   x=scale*w*math.copysign(abs(c)**.70,c)
   z=scale*h*math.copysign(abs(s)**.78,s)
   if notch and z<0:z+=scale*.041*math.exp(-(x/.054)**2)*(-s)
   d=y-(.103 if notch else .007)*(x/(.30 if notch else .068))**2
   V.append((xc+x,d if back else -d,zc+z))
 F=[(i*M+j,i*M+(j+1)%M,(i+1)*M+(j+1)%M,(i+1)*M+j) for i in range(5) for j in range(M)]
 F.extend([tuple(reversed(range(M))),tuple(range(5*M,6*M))])
 if back:F=[tuple(reversed(f)) for f in F]
 return surf(n,m,V,F)
goggles('Visor soft dark edge',.300,.150,.385,.100,dark)
goggles('Visor plum housing',.284,.139,.395,.069,plum)
goggles('Raised stitched piping',.262,.122,.402,.025,trim)
goggles('Recessed smoked glass',.245,.111,.408,.023,glass)
for s,lr in [(-1,'L'),(1,'R')]:
 ball('Eye_'+lr,(s*.120,-.398,.728),(.032,.014,.036),gold)
 b=empty('Arm_'+lr,(s*.321,-.002,.567),shell)
 capsule('Soft hanging arm',(0,0,0),(s*.064,-.01,-.239),.051,plum,b,.82)
 ball('Mitten',(s*.063,-.018,-.235),(.052,.037,.071),plum,b)
 ball('Mitten thumb',(s*.030,-.036,-.224),(.027,.025,.041),plum,b)
 f=empty('Leg_'+lr,(s*.133,.005,.316),root)
 capsule('Short boot stem',(0,0,0),(s*.008,0,-.250),.055,plum,f,.91)
 ball('Rounded forward toe',(s*.012,-.040,-.260),(.073,.089,.055),plum,f)
# Rear adjusting buckle, centered so the back has an identifiable design.
goggles('Rear buckle edge',.068,.058,.376,.036,dark,zc=.728,back=True,notch=False)
goggles('Rear buckle piping',.055,.048,.382,.024,trim,zc=.728,back=True,notch=False)
goggles('Rear buckle inset',.040,.033,.389,.017,plum,zc=.728,back=True,notch=False)
def bez(pts,t):
 p=[Vector(x) for x in pts]
 return (1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*(1-t)*t*t*p[2]+t**3*p[3]
sprout=empty('Sprout',(0,0,1.155),shell)
def blade(n,pts,w,angle):
 V=[];F=[];h=15;k=10
 def frame(t):
  p=bez(pts,t)
  d=(bez(pts,min(1,t+.01))-bez(pts,max(0,t-.01))).normalized()
  a=d.cross(Vector((sin(angle),cos(angle),.10))).normalized()
  b=a.cross(d).normalized()
  return p,a,b
 for i in range(h):
  t=i/(h-1);p,a,b=frame(t)
  width=.002+w*sin(pi*t)**.79
  for j in range(k):
   phi=2*pi*j/k;V.append(p+a*(width*cos(phi))+b*(width*.24*sin(phi)))
 for i in range(h-1):
  for j in range(k):F.append((i*k+j,i*k+(j+1)%k,(i+1)*k+(j+1)%k,(i+1)*k+j))
 o=surf(n,leaf,V,F,sprout)
 for s in [-1,1]:
  pts2=[]
  for i in range(15):
   t=i/16+.05;p,_,b=frame(t);p+=b*(s*(.003+(.002+w*sin(pi*t)**.79)*.24));pts2.append(p)
  tubes(n+' midrib',pts2,.0028,vein,sprout)
stem=[(0,.008,0),(-.029,.013,.118),(-.006,.013,.209),(.043,.019,.260)]
tubes('Main sprout stem',[bez(stem,i/15) for i in range(16)],.015,green,sprout)
tubes('Side sprout stem',[bez([(-.018,.012,.106),(-.036,.013,.167),(-.077,.018,.194),(-.111,.021,.218)],i/13) for i in range(14)],.010,green,sprout)
blade('Tall jade leaf',[(.018,.014,.173),(.064,.050,.259),(.128,.100,.339),(.219,.135,.387)],.084,.63)
blade('Short sage leaf',[(-.058,.016,.173),(-.105,-.020,.244),(-.174,-.072,.284),(-.224,-.115,.314)],.067,-.74)
bpy.ops.export_scene.gltf(filepath=str(dst/'nimo-onion.glb'),export_format='GLB',export_texcoords=False,export_vertex_color="ACTIVE")
if "--blend" in sys.argv: bpy.ops.wm.save_as_mainfile(filepath=str(dst/'nimo-onion.blend'))
if '--render' in sys.argv:
 scene=bpy.context.scene
 scene.render.engine='CYCLES';scene.cycles.samples=40;scene.cycles.use_denoising=False
 scene.render.resolution_x=540;scene.render.resolution_y=620;scene.render.resolution_percentage=100
 scene.world.color=(.32,.32,.32)
 scene.view_settings.view_transform='AgX'
 def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
 def area(pos,power,size):
  L=bpy.data.lights.new('Softbox','AREA');L.energy=power;L.shape='DISK';L.size=size
  ob=bpy.data.objects.new('Softbox',L);scene.collection.objects.link(ob);ob.location=pos;aim(ob,(0,0,.7))
 area((-3,-4,5),410,4);area((2,3,4.8),380,4);area((3,-2,2.4),115,3)
 ground=mat('Sage studio floor','859e6e')
 bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.004));bpy.context.object.data.materials.append(ground)
 C=bpy.data.cameras.new('Turnaround');cam=bpy.data.objects.new('Turnaround',C);scene.collection.objects.link(cam);C.type='ORTHO';C.ortho_scale=1.96;scene.camera=cam
 for name,a in [('front',0),('side',pi/2),('back',pi),('rear-three-quarter',pi*3/4)]:
  cam.location=(4*sin(a),-4*cos(a),1.35);aim(cam,(0,0,.77))
  scene.render.filepath=str(dst/(name+'.png'));bpy.ops.render.render(write_still=True)

