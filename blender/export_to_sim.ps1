# Re-exporta tus cambios de yaris_2009.blend directamente al simulador (.glb)
$blender = "E:\Programa\Blender\blender.exe"
$blendFile = "g:\My Drive\Camino Real\blender\yaris_2009.blend"
$outGlb = "g:\My Drive\Camino Real\simulador\public\models\yaris_2009.glb"

& $blender $blendFile --background --python-expr "import bpy; bpy.ops.export_scene.gltf(filepath=r'$outGlb', export_format='GLB', export_yup=True, export_apply=True, export_materials='EXPORT'); print('Exported OK')"
Write-Host "Actualizado $outGlb — recarga http://localhost:5173 con F5" -ForegroundColor Green
