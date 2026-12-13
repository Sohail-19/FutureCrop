from .schemas import ModuleId, ModuleMetadata

MODULE_REGISTRY = {
    module_id: ModuleMetadata(id=module_id, name=name, status="available" if module_id == ModuleId.WEATHER else "planned", planned_features=count)
    for module_id, name, count in (
        (ModuleId.CROP, "Crop Intelligence", 10),
        (ModuleId.WEATHER, "AgriWeather Intelligence", 23),
        (ModuleId.MARKET, "Market Intelligence", 8),
        (ModuleId.SCHEMES, "Government Schemes Advisor", 12),
        (ModuleId.ASSISTANT, "AI Farming Assistant", 11),
    )
}
