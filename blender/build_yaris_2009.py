import bpy
import bmesh
import math
import os

# ==============================================================================
# Blender 4.5 Procedural High-Detail 2009 Toyota Yaris (XP90) Super White Builder
# Coordinate system exported to glTF (+Y Up, +Z Forward, +X Left in Three.js):
# In Blender (+Z Up, +Y Forward -> glTF exporter with export_yup=True maps:
#   Blender X -> glTF X
#   Blender Y -> glTF -Z
#   Blender Z -> glTF +Y
# So to have the car face +Z in Three.js, we build it facing -Y in Blender!
# Then Left (+X in Three.js) is +X in Blender!
# ==============================================================================

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, base_color, roughness=0.3, metallic=0.0, coat=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'HASHED'
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat

def set_smooth(obj):
    if obj.type == 'MESH':
        for poly in obj.data.polygons:
            poly.use_smooth = True

def add_subsurf(obj, levels=2):
    mod = obj.modifiers.new(name="Subsurf", type='SUBSURF')
    mod.levels = levels
    mod.render_levels = levels

def build_body_shell(mat_white):
    """
    Sculpts a smooth, aerodynamic 2009 Toyota Yaris XP90 5-door hatchback body
    by lofting cross-sections along the vehicle length (Y axis, facing -Y = front).
    Real dimensions: length ~3.82m (-1.92 front to +1.90 rear), width ~1.69m, height ~1.52m.
    """
    mesh = bpy.data.meshes.new("Yaris_Body_Mesh")
    obj = bpy.data.objects.new("Yaris_Body", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_white)

    bm = bmesh.new()

    # Cross-section stations from FRONT (y = -1.92) to REAR (y = +1.90)
    # Each station: (y, z_bottom, z_belt, z_roof, w_bottom, w_belt, w_roof)
    stations = [
        (-1.92, 0.25, 0.44, 0.56, 0.54, 0.62, 0.50),  # Front bumper nose
        (-1.76, 0.23, 0.56, 0.72, 0.74, 0.80, 0.68),  # Front bumper / headlights
        (-1.42, 0.22, 0.74, 0.85, 0.82, 0.85, 0.74),  # Front wheel arch / hood mid
        (-1.02, 0.22, 0.82, 0.94, 0.83, 0.86, 0.74),  # Hood cowl / base of windshield
        (-0.42, 0.22, 0.86, 1.46, 0.83, 0.86, 0.64),  # Top of windshield / A-pillar
        ( 0.25, 0.22, 0.88, 1.52, 0.83, 0.86, 0.64),  # Roof peak (B-pillar)
        ( 1.05, 0.22, 0.92, 1.46, 0.82, 0.85, 0.62),  # Rear roof / C-pillar top
        ( 1.58, 0.23, 0.94, 1.12, 0.79, 0.82, 0.64),  # Rear hatch mid
        ( 1.84, 0.25, 0.78, 0.92, 0.72, 0.76, 0.60),  # Rear bumper upper
        ( 1.92, 0.28, 0.48, 0.66, 0.56, 0.62, 0.50),  # Rear bumper tail
    ]

    rings = []
    for (y, zb, zm, zr, wb, wm, wr) in stations:
        # 10-point symmetrical cross-section ring (CCW looking from +Y)
        pts = [
            ( 0.0,       zb),   # 0 bottom center
            ( wb * 0.88, zb + 0.02), # 1 bottom-left
            ( wm,        zm * 0.58 + zb * 0.42), # 2 lower flank left
            ( wm * 0.98, zm),   # 3 beltline left
            ( wr,        zr - 0.03), # 4 roof rail left
            ( 0.0,       zr),   # 5 roof center
            (-wr,        zr - 0.03), # 6 roof rail right
            (-wm * 0.98, zm),   # 7 beltline right
            (-wm,        zm * 0.58 + zb * 0.42), # 8 lower flank right
            (-wb * 0.88, zb + 0.02), # 9 bottom-right
        ]
        ring = [bm.verts.new((px, y, pz)) for (px, pz) in pts]
        rings.append(ring)

    n = len(rings[0])
    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for i in range(n):
            ni = (i + 1) % n
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # Cap front & rear smoothly
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    add_subsurf(obj, levels=2)
    set_smooth(obj)
    return obj

def create_box(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.0, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    if parent:
        obj.parent = parent
    return obj

def create_wheel(name, loc, mat_tire, mat_rim, mat_disc, mat_caliper):
    """Creates a detailed 185/60 R15 wheel + 6-spoke alloy rim + disc + caliper."""
    empty = bpy.data.objects.new(name, None)
    empty.location = loc
    bpy.context.collection.objects.link(empty)

    # Tire (rounded torus + sidewall cylinder)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.301, depth=0.195, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    tire = bpy.context.active_object
    tire.name = f"{name}_Tire"
    tire.data.materials.append(mat_tire)
    bev = tire.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.032
    bev.segments = 4
    set_smooth(tire)
    tire.parent = empty

    # Alloy rim barrel
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.205, depth=0.202, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    rim = bpy.context.active_object
    rim.name = f"{name}_Rim"
    rim.data.materials.append(mat_rim)
    set_smooth(rim)
    rim.parent = empty

    # Brake rotor disc
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.152, depth=0.03, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    disc = bpy.context.active_object
    disc.name = f"{name}_Disc"
    disc.data.materials.append(mat_disc)
    set_smooth(disc)
    disc.parent = empty

    # 6 alloy spokes
    side_sign = 1 if loc[0] > 0 else -1
    for k in range(6):
        ang = (k / 6.0) * math.pi * 2.0
        sp = create_box(
            f"{name}_Spoke_{k}",
            (0.025, 0.038, 0.18),
            (side_sign * 0.095, math.sin(ang) * 0.10, math.cos(ang) * 0.10),
            rot=(-ang, 0, 0),
            mat=mat_rim,
            bevel=0.005,
            parent=empty,
        )

    # Center hub cap
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.045, depth=0.215, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    hub = bpy.context.active_object
    hub.name = f"{name}_Hub"
    hub.data.materials.append(mat_rim)
    set_smooth(hub)
    hub.parent = empty

    # Brake caliper
    create_box(
        f"{name}_Caliper",
        (0.06, 0.08, 0.11),
        (side_sign * 0.04, 0.10, 0.04),
        mat=mat_caliper,
        bevel=0.01,
        parent=empty,
    )

    return empty

def build_yaris():
    clear_scene()

    # Materials (PBR Metallic-Roughness + Clearcoat for glTF 2.0)
    mat_white = make_mat("Yaris_SuperWhite_040", (0.94, 0.96, 0.98), roughness=0.14, metallic=0.08, coat=1.0)
    mat_trim = make_mat("Yaris_DarkTrim", (0.04, 0.045, 0.055), roughness=0.58, metallic=0.12)
    mat_glass = make_mat("Yaris_Glass", (0.04, 0.08, 0.12), roughness=0.04, metallic=0.15, coat=1.0, alpha=0.68)
    mat_windshield = make_mat("Yaris_Windshield", (0.05, 0.09, 0.13), roughness=0.04, metallic=0.1, coat=1.0, alpha=0.35)
    mat_chrome = make_mat("Yaris_Chrome", (0.90, 0.93, 0.96), roughness=0.10, metallic=0.96)
    mat_headlight = make_mat("Yaris_Headlight", (0.98, 0.98, 0.95), roughness=0.08, emission=(1.0, 0.96, 0.85), emission_strength=1.4)
    mat_taillight = make_mat("Yaris_Taillight", (0.72, 0.04, 0.06), roughness=0.14, emission=(1.0, 0.08, 0.10), emission_strength=0.9)
    mat_tire = make_mat("Yaris_Tire", (0.035, 0.038, 0.042), roughness=0.84, metallic=0.0)
    mat_rim = make_mat("Yaris_AlloyRim", (0.78, 0.81, 0.85), roughness=0.22, metallic=0.85)
    mat_disc = make_mat("Yaris_BrakeDisc", (0.55, 0.58, 0.62), roughness=0.28, metallic=0.9)
    mat_caliper = make_mat("Yaris_Caliper", (0.75, 0.08, 0.10), roughness=0.35, metallic=0.3)
    mat_plate = make_mat("Yaris_Plate", (0.90, 0.92, 0.94), roughness=0.35)
    mat_dash = make_mat("Yaris_Dash", (0.06, 0.07, 0.09), roughness=0.78)
    mat_silver = make_mat("Yaris_InteriorSilver", (0.58, 0.62, 0.68), roughness=0.32, metallic=0.72)

    # Root Car Body Empty (tilts with pitch/roll in Three.js)
    car_root = bpy.data.objects.new("Yaris_BodyGroup", None)
    bpy.context.collection.objects.link(car_root)

    # 1. Smooth Subsurf Body Shell
    body = build_body_shell(mat_white)
    body.parent = car_root

    # 2. Dark Wheel Arch Liners (contrast around wheels)
    for y_pos in (-1.23, 1.23):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.355, depth=1.68, location=(0, y_pos, 0.31), rotation=(0, math.pi / 2, 0))
        arch = bpy.context.active_object
        arch.name = f"WheelArch_{'F' if y_pos < 0 else 'R'}"
        arch.data.materials.append(mat_trim)
        set_smooth(arch)
        arch.parent = car_root

    # 3. Glass Greenhouse (tucked flush into the Subsurf curved cabin!)
    create_box("Yaris_Windshield", (1.14, 0.58, 0.03), (0, -0.70, 1.13), rot=(0.68, 0, 0), mat=mat_windshield, bevel=0.008, parent=car_root)
    create_box("Yaris_RearGlass", (1.06, 0.44, 0.03), (0, 1.44, 1.18), rot=(-0.82, 0, 0), mat=mat_glass, bevel=0.008, parent=car_root)
    for side in (1, -1):
        create_box(f"Yaris_SideGlass_{side}", (0.03, 1.38, 0.34), (side * 0.66, 0.28, 1.14), rot=(0, -side * 0.28, 0), mat=mat_glass, bevel=0.008, parent=car_root)
        create_box(f"Yaris_BPillar_{side}", (0.04, 0.08, 0.36), (side * 0.665, 0.22, 1.14), rot=(0, -side * 0.28, 0), mat=mat_trim, parent=car_root)

    # 4. Front Grille, Lower Air Dam, Headlights & Chrome Toyota Emblem
    create_box("Front_Grille_Upper", (0.86, 0.08, 0.14), (0, -1.86, 0.56), mat=mat_trim, bevel=0.02, parent=car_root)
    create_box("Front_Grille_Lower", (1.10, 0.08, 0.14), (0, -1.88, 0.34), mat=mat_trim, bevel=0.02, parent=car_root)
    for side in (1, -1):
        create_box(f"Headlight_{side}", (0.36, 0.16, 0.14), (side * 0.56, -1.78, 0.62), rot=(0.15, 0, -side * 0.28), mat=mat_headlight, bevel=0.03, parent=car_root)
        create_box(f"SideMirror_{side}", (0.18, 0.12, 0.10), (side * 0.90, -0.54, 0.94), mat=mat_white, bevel=0.025, parent=car_root)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.052, minor_radius=0.011, location=(0, -1.91, 0.57), rotation=(math.pi / 2, 0, 0))
    emblem_f = bpy.context.active_object
    emblem_f.name = "Emblem_Front"
    emblem_f.data.materials.append(mat_chrome)
    set_smooth(emblem_f)
    emblem_f.parent = car_root

    # 5. Rear Fascia: Wrap-around Taillights, Diffuser, License Plate, Rear Emblem, Exhaust
    for side in (1, -1):
        create_box(f"Taillight_{side}", (0.34, 0.14, 0.20), (side * 0.58, 1.82, 0.80), rot=(0, 0, side * 0.24), mat=mat_taillight, bevel=0.028, parent=car_root)
    create_box("Rear_Diffuser", (1.32, 0.10, 0.14), (0, 1.88, 0.30), mat=mat_trim, bevel=0.02, parent=car_root)
    create_box("Rear_Plate", (0.36, 0.03, 0.14), (0, 1.91, 0.56), mat=mat_plate, bevel=0.005, parent=car_root)
    create_box("Rear_Wiper", (0.30, 0.02, 0.02), (-0.06, 1.69, 1.06), rot=(0, 0.1, 0), mat=mat_trim, parent=car_root)

    bpy.ops.mesh.primitive_torus_add(major_radius=0.045, minor_radius=0.010, location=(0, 1.88, 0.82), rotation=(math.pi / 2, 0, 0))
    emblem_r = bpy.context.active_object
    emblem_r.name = "Emblem_Rear"
    emblem_r.data.materials.append(mat_chrome)
    set_smooth(emblem_r)
    emblem_r.parent = car_root

    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.042, depth=0.22, location=(-0.48, 1.90, 0.24), rotation=(math.pi / 2, 0, 0))
    exh = bpy.context.active_object
    exh.name = "Exhaust_Tip"
    exh.data.materials.append(mat_chrome)
    set_smooth(exh)
    exh.parent = car_root

    # Optional Sport Spoiler (toggled in Three.js on Race upgrades)
    spoiler = bpy.data.objects.new("Yaris_Spoiler", None)
    bpy.context.collection.objects.link(spoiler)
    spoiler.parent = car_root
    create_box("Spoiler_Wing", (1.28, 0.20, 0.04), (0, 1.38, 1.50), rot=(-0.10, 0, 0), mat=mat_trim, bevel=0.01, parent=spoiler)
    for side in (1, -1):
        create_box(f"Spoiler_Strut_{side}", (0.045, 0.12, 0.14), (side * 0.44, 1.34, 1.43), mat=mat_trim, parent=spoiler)

    # 6. Cockpit Interior & Steering Wheel (LHD: driver at +X = +0.35m, facing -Y)
    create_box("Cockpit_Dash", (1.42, 0.52, 0.22), (0, -0.68, 0.85), mat=mat_dash, bevel=0.03, parent=car_root)
    create_box("Cockpit_CenterPod", (0.40, 0.15, 0.16), (0, -0.62, 1.01), rot=(0, 0, -0.18), mat=mat_trim, bevel=0.02, parent=car_root)
    for side in (1, -1):
        create_box(f"Cockpit_ConsoleTrim_{side}", (0.032, 0.14, 0.30), (side * 0.13, -0.45, 0.72), mat=mat_silver, parent=car_root)
    create_box("Cockpit_RearviewMirror", (0.24, 0.03, 0.06), (0, -0.44, 1.35), mat=mat_trim, bevel=0.008, parent=car_root)

    sw_empty = bpy.data.objects.new("SteeringWheel", None)
    sw_empty.location = (0.35, -0.34, 0.94)
    sw_empty.rotation_euler = (-0.22, 0, 0)
    bpy.context.collection.objects.link(sw_empty)
    sw_empty.parent = car_root

    bpy.ops.mesh.primitive_torus_add(major_radius=0.165, minor_radius=0.022, location=(0, 0, 0), rotation=(math.pi / 2, 0, 0))
    sw_rim = bpy.context.active_object
    sw_rim.name = "SW_Rim"
    sw_rim.data.materials.append(mat_trim)
    set_smooth(sw_rim)
    sw_rim.parent = sw_empty

    create_box("SW_SpokeH", (0.29, 0.02, 0.038), (0, 0, 0), mat=mat_silver, bevel=0.005, parent=sw_empty)
    create_box("SW_SpokeV", (0.045, 0.02, 0.15), (0, 0, -0.075), mat=mat_silver, bevel=0.005, parent=sw_empty)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.06, depth=0.04, location=(0, 0, 0), rotation=(math.pi / 2, 0, 0))
    sw_hub = bpy.context.active_object
    sw_hub.name = "SW_Hub"
    sw_hub.data.materials.append(mat_trim)
    set_smooth(sw_hub)
    sw_hub.parent = sw_empty

    # 7. Four Independent Wheel Nodes (FL, FR, RL, RR)
    # In Blender (-Y = Forward, +X = Left):
    # FL = (+0.78, -1.23, 0.301), FR = (-0.78, -1.23, 0.301), RL = (+0.78, +1.23, 0.301), RR = (-0.78, +1.23, 0.301)
    wheel_defs = [
        ("Wheel_FL", ( 0.78, -1.23, 0.301)),
        ("Wheel_FR", (-0.78, -1.23, 0.301)),
        ("Wheel_RL", ( 0.78,  1.23, 0.301)),
        ("Wheel_RR", (-0.78,  1.23, 0.301)),
    ]
    for wname, wloc in wheel_defs:
        create_wheel(wname, wloc, mat_tire, mat_rim, mat_disc, mat_caliper)

    # Save editable .blend project
    blend_path = r"g:\My Drive\Camino Real\blender\yaris_2009.blend"
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"Saved Blender project: {blend_path}")

    # Export glTF 2.0 (.glb) directly to simulator public/models/
    glb_path = r"g:\My Drive\Camino Real\simulador\public\models\yaris_2009.glb"
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
    )
    print(f"Exported GLB model: {glb_path} ({os.path.getsize(glb_path)/1024:.1f} KB)")

if __name__ == "__main__":
    build_yaris()
