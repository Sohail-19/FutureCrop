from .schemas import ModuleId, ModuleMetadata

MODULE_REGISTRY = {
    module_id: ModuleMetadata(id=module_id, name=name, status=status, planned_features=count)
    for module_id, name, count, status in (
        (ModuleId.CROP, "Crop Intelligence", 10, "partial"),
        (ModuleId.WEATHER, "AgriWeather Intelligence", 23, "available"),
        (ModuleId.MARKET, "Market Intelligence", 8, "partial"),
        (ModuleId.SCHEMES, "Government Schemes Advisor", 12, "partial"),
        (ModuleId.ASSISTANT, "AI Farming Assistant", 11, "partial"),
    )
}
