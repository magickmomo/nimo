"""Reference-led pebble Nimo.

From web/: blender -b --factory-startup --python scripts/build-nimo-pebble.py
Optional: -- --render /absolute/output/directory for a preview and editable blend.
"""
from pathlib import Path
from math import cos, sin, pi, sqrt, copysign
import sys
from mathutils import Vector
import bpy

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def linear(v):
    v /= 255
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4


def color(name, hex_color, glow=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    rgb = tuple(linear(int(hex_color[i:i + 2], 16)) for i in (0, 2, 4))
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = .88
    if glow:
        shader.inputs["Emission Color"].default_value = (*rgb, 1)
        shader.inputs["Emission Strength"].default_value = glow
    return material


def group(name, xyz=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz
    return obj


def rounded(name, parent, xyz, dims, radius, material, segments=5):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Rounded profile", "BEVEL")
    bevel.width = radius
    bevel.segments = segments
    bevel.harden_normals = True
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    normals = obj.modifiers.new("Flat panels", "WEIGHTED_NORMAL")
    normals.keep_sharp = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


def soft_foot(name, parent, xyz, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1)
    obj = bpy.context.object
    obj.name = name
    for vert in obj.data.vertices:
        vert.co = tuple(copysign(abs(v)**.87, v)*d/2 for v,d in zip(vert.co, (.145,.172,.105)))
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


def pebble(parent, material):
    # A smooth egg, not a sphere or a rounded cube. Its broadest section is
    # below the middle and the crown rolls a little toward the face.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1)
    obj = bpy.context.object
    obj.name = "Outer shell"
    colors = obj.data.color_attributes.new(name="Felt tint", type="FLOAT_COLOR", domain="POINT")
    for i, vert in enumerate(obj.data.vertices):
        x, y, z = vert.co
        bulge = (1 - .17 * z) / 1.014
        radial = max(sqrt(x*x + y*y), 1e-6)**(-.10)
        vert.co = (.382 * x * bulge * radial, .350 * y * bulge * radial - .016 * z, .375 * z)
        tint = .974 + .026 * sin(x * 131 + y * 99 + z * 61) * cos(y * 77 - z * 39)
        colors.data[i].color = (tint, tint, tint * .994, 1)
    obj.data.color_attributes.active_color = colors
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = (0, 0, .389)
    return obj


def face_panel(name, parent, w, h, corner, rings, material):
    # Rounded-rectangle cross sections with a gentle horizontal bow. The
    # back tucks inside the egg; the front stays flat enough for round eyes.
    verts = []
    for scale, depth in rings:
        for cx, cz, start in ((1, 1, 0), (-1, 1, pi/2), (-1, -1, pi), (1, -1, 3*pi/2)):
            for k in range(7):
                a = start + k*pi/12
                x = scale*(cx*(w/2-corner) + corner*cos(a))
                z = scale*(cz*(h/2-corner) + corner*sin(a))
                verts.append((x, -depth + .040 + .045*(x/(w/2))**2, .480 + z))
    n = 28
    faces = [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j)
             for i in range(len(rings)-1) for j in range(n)]
    faces += [tuple(reversed(range(n))), tuple(range((len(rings)-1)*n, len(rings)*n))]
    import bmesh
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(material)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def eye(name, parent, xyz, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=.044)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.parent = parent
    obj.location = xyz
    obj.scale.y = .36


cream = color("Cream felt shell", "FAE7B4")
plum = color("Muted purple felt", "55465D")
rim = color("Purple faceplate rim", "4C3D55")
glass = color("Deep muted purple faceplate", "352F40")
amber = color("Pale butter-yellow eyes", "FFF09D", .35)
root = group("Nimo")
root.scale = (.84, .84, .84)
leg_extension = .14
hip_inset = .105
body = group("Shell", (0, 0, .21 + leg_extension), root)
pebble(body, cream)
face_panel("Face rim", body, .525, .347, .126,
           [(.83, .218), (.98, .302), (1, .365), (.96, .398), (.88, .410), (.05, .410)], rim)
face_panel("Face inset", body, .489, .315, .116,
           [(.88, .391), (1, .409), (.98, .425), (.91, .432), (.05, .432)], glass)

for sign, side in ((-1, "L"), (1, "R")):
    ex = sign * .108
    eye("Eye_" + side, body, (ex, -.432 + .040 + .045*(ex/(.489/2))**2-.008, .483), amber)
    for row, y in (("Front", -.133), ("Hind", .133)):
        # The four independent original pivots still drive the existing gait.
        # Their soles retain the original ground height.
        extension = leg_extension + hip_inset
        foot = group("Leg_" + row + "_" + side, (sign * .110, y, .245 + extension), root)
        rounded("Leg " + row + " " + side, foot, (0, 0, -.083 - extension / 2),
                (.110, .117, .209 + extension), .045, plum, segments=3)
        soft_foot("Foot " + row + " " + side, foot, (0, -.035, -.1925 - extension), plum)

def helmet_dome(parent, material):
    sides, bands = 24, 6
    verts = []
    for row in range(bands):
        angle = pi * row / (2 * bands)
        for side in range(sides):
            turn = 2 * pi * side / sides
            verts.append((.337 * cos(angle) * cos(turn),
                          .281 * cos(angle) * sin(turn),
                          .660 + .222 * sin(angle)))
    top = len(verts)
    verts.append((0, 0, .882))
    faces = []
    for row in range(bands - 1):
        for side in range(sides):
            a, b = row * sides + side, row * sides + (side + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces += [((bands - 1) * sides + side, (bands - 1) * sides + (side + 1) % sides, top)
              for side in range(sides)]
    faces.append(tuple(reversed(range(sides))))
    mesh = bpy.data.meshes.new("Rounded helmet dome")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Helmet dome", mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(material)
    for polygon in mesh.polygons[:-1]:
        polygon.use_smooth = True


def lamp_part(parent, name, y, radius, depth, material):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=depth)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = (0, y, .746)
    obj.rotation_euler.x = pi / 2
    obj.data.materials.append(material)
    bevel = obj.modifiers.new("Soft lamp edges", "BEVEL")
    bevel.width = .007
    bevel.segments = 2


ochre = color("Honey ochre painted helmet", "D99C47")
edge = color("Brass trim", "92603F")
lens = color("Warm headlamp", "FFF1BD", .7)
helmet = group("MiningHelmet", parent=body)
helmet_dome(helmet, ochre)
def brim_layer(name, y, z, width, length, depth, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=.5, depth=depth * 2)
    rim = bpy.context.object
    rim.name = name
    rim.parent = helmet
    rim.location = (0, y, z)
    rim.scale = (width, length, .5)
    rim.data.materials.append(mat)
    soft = rim.modifiers.new("Rolled brim edge", "BEVEL")
    soft.width = .018
    soft.segments = 2


brim_layer("Helmet brim trim", -.018, .651, .696, .651, .052, edge)
brim_layer("Helmet brim", -.021, .671, .704, .664, .043, ochre)
lamp_part(helmet, "Lamp housing", -.278, .083, .092, plum)
lamp_part(helmet, "Lamp brass ring", -.329, .076, .028, edge)
lamp_part(helmet, "Lamp warm lens", -.347, .058, .014, lens)

output = Path(__file__).resolve().parents[1] / "public/models/world-005/nimo-pebble.glb"
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_apply=True,
                          export_texcoords=False, export_vertex_color="ACTIVE")

if "--render" in sys.argv:
    dst = Path(sys.argv[-1])
    dst.mkdir(parents=True, exist_ok=True)
    # The world toggles the helmet only when equipped. Render the base design.
    for obj in [helmet, *helmet.children_recursive]:
        obj.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=str(dst / "nimo-pebble.blend"))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 560
    scene.render.resolution_y = 660
    scene.render.resolution_percentage = 100
    scene.world.color = (.32, .32, .32)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = .55
    def aim(obj, target):
        obj.rotation_euler = (Vector(target)-obj.location).to_track_quat("-Z", "Y").to_euler()
    def area(pos, power, size):
        light = bpy.data.lights.new("Softbox", "AREA")
        light.energy = power
        light.shape = "DISK"
        light.size = size
        obj = bpy.data.objects.new("Softbox", light)
        scene.collection.objects.link(obj)
        obj.location = pos
        aim(obj, (0, 0, .5))
    area((-3, -4, 5), 460, 4)
    area((2, 3, 4), 340, 4)
    area((3, -3, 2.5), 85, 3)
    floor = color("Warm ivory studio floor", "EFE4D4")
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.004))
    bpy.context.object.data.materials.append(floor)
    camera = bpy.data.cameras.new("Turnaround")
    cam = bpy.data.objects.new("Turnaround", camera)
    scene.collection.objects.link(cam)
    scene.camera = cam
    camera.type = "ORTHO"
    camera.ortho_scale = 1.28
    for name, angle in (("pebble-preview", .49), ("pebble-front", 0), ("pebble-side", pi/2)):
        cam.location = (4*sin(angle), -4*cos(angle), 1.85 if name == "pebble-preview" else .70)
        aim(cam, (0, 0, .47))
        scene.render.filepath = str(dst / (name + ".png"))
        bpy.ops.render.render(write_still=True)
