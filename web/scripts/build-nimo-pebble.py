"""Reference-led pebble Nimo.

From web/: blender -b --factory-startup --python scripts/build-nimo-pebble.py
Optional: -- --render /absolute/output/directory for a preview and editable blend.
"""
from pathlib import Path
from math import cos, sin, pi, sqrt, copysign, exp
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
        vert.co = tuple(copysign(abs(v)**.87, v)*d/2 for v,d in zip(vert.co, (.145,.184,.100)))
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


def pebble(parent, material):
    # A smooth egg, not a sphere or a rounded cube. Its broadest section is
    # below the middle and the crown rolls a little toward the face.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=30, radius=1)
    obj = bpy.context.object
    obj.name = "Outer shell"
    colors = obj.data.color_attributes.new(name="Felt tint", type="FLOAT_COLOR", domain="POINT")
    for i, vert in enumerate(obj.data.vertices):
        x, y, z = vert.co
        bulge = (1 - .19 * z) / 1.017
        radial = max(sqrt(x*x + y*y), 1e-6)**(-.10)
        # The face-facing half is slightly flatter than the full rear curve,
        # allowing the inset faceplate to nest into the shell instead of
        # projecting like goggles.
        depth = .296 if y < 0 else .350
        # Give the rear hemisphere more volume without shifting the face,
        # crown, lateral silhouette or leg pivots. The quadratic offset
        # eases smoothly to zero at the side seam and both vertical poles.
        rear_rounding = .046 * max(y, 0)**2
        # Keep the lower curve broad at the leg attachments, matching the
        # reference's low, rounded belly rather than exposing the hips.
        height = z if z >= 0 else z * (1 + .10 * (1 - z*z))
        vert.co = (.388 * x * bulge * radial, (depth * y + rear_rounding) * bulge * radial - .007 * z, .375 * height)
        tint = .984 + .016 * sin(x * 131 + y * 99 + z * 61) * cos(y * 77 - z * 39)
        # Bake soft contact shading directly into the shell around the
        # rounded panel. This stays attached when Nimo turns or breathes.
        px, py, pz = vert.co
        distance = sqrt(max(abs(px)-.099, 0)**2 + max(abs(pz-.102)-.029, 0)**2)
        if py < 0:
            strength = .58 if pz < .095 else .27
            tint *= 1 - strength * exp(-(max(0, distance-.130)/.033)**2)
        colors.data[i].color = (tint, tint, tint * .994, 1)
    obj.data.color_attributes.active_color = colors
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = (0, 0, .389)
    return obj


def face_panel(name, parent, w, h, corner, rings, material):
    # Rounded-rectangle cross sections. The roof stays at almost one
    # height from the recessed shell attachment to the rounded front edge.
    # At the bottom the face narrows into the shell, forming a shallow wedge.
    verts = []
    for scale, depth, roof_scale in rings:
        for cx, cz, start in ((1, 1, 0), (-1, 1, pi/2), (-1, -1, pi), (1, -1, 3*pi/2)):
            for k in range(11):
                a = start + k*pi/20
                x = scale*(cx*(w/2-corner) + corner*cos(a))
                section_z = cz*(h/2-corner) + corner*sin(a)
                z = scale * section_z
                # Independent roof height keeps the top straight in profile,
                # while preserving the rounded front silhouette and corners.
                if section_z > 0:
                    z += (roof_scale-scale) * section_z * (section_z/(h/2))**2
                # The front is nearly vertical. Its lower edge retreats a
                # little, bringing the wedge into the shell without moving eyes.
                lower_taper = .019 * max(0, -z/(h/2))**2
                upper_bevel = .002 * max(0, z/(h/2))**2
                verts.append((x, -depth + .091 + .030*(x/(w/2))**2 + lower_taper + upper_bevel, .491 + z))
    n = 44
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
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=.0425)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.parent = parent
    obj.location = xyz
    obj.scale.y = .36


# Base colours from the predecessor's live capsule shell and legs,
# with the plum housing, smoked glass and golden eyes from its fitted visor.
# Keep the Pebble material response, shape and vertex tint intact.
cream = color("Cream felt shell", "F8E7C9", .51)
plum = color("Muted purple felt", "644D70", .24)
rim = color("Purple faceplate rim", "543450", .25)
glass = color("Deep muted purple faceplate", "281B2C", .22)
amber = color("Pale butter-yellow eyes", "FFDC7F", .62)
root = group("Nimo")
root.scale = (.84, .84, .84)
leg_extension = .14
hip_inset = .105
body = group("Shell", (0, 0, .21 + leg_extension), root)
pebble(body, cream)
face_panel("Face rim", body, .484, .350, .146,
           [(.06, .140, .06), (.89, .265, 1), (.98, .315, 1), (1, .365, 1), (.975, .391, .994), (.91, .404, .95), (.05, .404, .05)], rim)
face_panel("Face inset", body, .462, .324, .138,
           [(.88, .397, .88), (1, .409, 1), (.98, .422, .98), (.93, .430, .93), (.05, .430, .05)], glass)

# Rear legs sit in the shell's shade. Separate materials preserve
# that depth in the garden, where the character does not self-shadow.
hind_plum = color("Shaded purple felt", "4F3C59", .20)
for sign, side in ((-1, "L"), (1, "R")):
    ex = sign * .101
    eye("Eye_" + side, body, (ex, -.430 + .091 + .030*(ex/(.462/2))**2-.006, .512), amber)
    for row, y in (("Front", -.144), ("Hind", .144)):
        # The four independent original pivots still drive the existing gait.
        # Their soles retain the original ground height.
        leg_material = plum if row == "Front" else hind_plum
        extension = leg_extension + hip_inset
        foot = group("Leg_" + row + "_" + side, (sign * .108, y, .245 + extension), root)
        rounded("Leg " + row + " " + side, foot, (0, 0, -.083 - extension / 2),
                (.113, .115, .209 + extension), .052, leg_material, segments=4)
        soft_foot("Foot " + row + " " + side, foot, (0, -.039, -.195 - extension), leg_material)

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
    scene.world.color = (.24, .21, .18)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = .70
    scene.view_settings.look = "AgX - Medium High Contrast"
    def aim(obj, target):
        obj.rotation_euler = (Vector(target)-obj.location).to_track_quat("-Z", "Y").to_euler()
    def area(pos, power, size):
        light = bpy.data.lights.new("Softbox", "AREA")
        light.energy = power
        light.color = (1.0, .97, .88)
        light.shape = "DISK"
        light.size = size
        obj = bpy.data.objects.new("Softbox", light)
        scene.collection.objects.link(obj)
        obj.location = pos
        aim(obj, (0, 0, .5))
    area((-3, -4, 5), 690, 3.5)
    area((2, 3, 4), 360, 4)
    area((3, -3, 2.5), 55, 3)
    floor = color("Warm ivory studio floor", "F7E7D0")
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.004))
    bpy.context.object.data.materials.append(floor)
    camera = bpy.data.cameras.new("Turnaround")
    cam = bpy.data.objects.new("Turnaround", camera)
    scene.collection.objects.link(cam)
    scene.camera = cam
    camera.type = "ORTHO"
    camera.ortho_scale = 1.28
    for name, angle in (("pebble-preview", .44), ("pebble-front", 0), ("pebble-side", pi/2)):
        cam.location = (4*sin(angle), -4*cos(angle), 1.77 if name == "pebble-preview" else .70)
        aim(cam, (0, 0, .47))
        scene.render.filepath = str(dst / (name + ".png"))
        bpy.ops.render.render(write_still=True)
