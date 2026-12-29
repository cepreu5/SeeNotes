# Logon Flow

Графика и описание на **Logon Flow** (към 2026-12-27; включва оптимистичния старт с локални данни):

```mermaid
flowchart TD
    Start([Стартиране на приложението]) --> CheckOffline{Има ли интернет?}

    %% Офлайн режим
    CheckOffline -- Не --> OfflineMode[Офлайн режим: Зареждане от IndexedDB / Кеш]
    OfflineMode --> RenderUI([Готово: Приложението работи офлайн])

    %% Онлайн режим
    CheckOffline -- Да --> CheckStoredToken{Наличен ли е валиден токен в Storage?}
    
    CheckStoredToken -- Да --> StartAppDirect[Директно стартиране: startApp]
    
    CheckStoredToken -- Изтекъл + RememberMe --> SilentRefresh[Тих refresh на токена]
    SilentRefresh -- Успешен --> StartAppDirect
    SilentRefresh -- Неуспешен --> CheckLocalData{Има ли локални данни в IndexedDB?}

    CheckStoredToken -- Не --> CheckLocalData
    CheckLocalData -- Да --> OptimisticStart["Оптимистичен старт: локалните бележки се показват веднага, синхронизацията е спряна (isSyncSuspended), повторен вход от бутона за режим"]
    OptimisticStart --> RenderUIOnline
    CheckLocalData -- Не --> ShowLoginPage[Показване на Логин Екран]

    %% Логин действие
    ShowLoginPage --> UserClicksAuth["Потребителят натиска 'Вход с Google' (handleAuthClick)"]
    UserClicksAuth --> OAuthBase["Google OAuth с базови права (SCOPES_BASE)<br><i>drive.file, drive.appdata, userinfo.email</i>"]
    
    OAuthBase --> AuthSuccess["authCallback: Запазване на токен и скриване на Логин екрана"]
    AuthSuccess --> InitMainLogic["startApp -> mainLogic: Показване на Loader екран"]

    %% Проверка на състоянието на акаунта
    InitMainLogic --> CheckLocalCache{Има ли локален кеш в localStorage?}
    
    CheckLocalCache -- Да (folderSetupDone) --> LoadNotes["Зареждане на бележки от CX-Notes"]
    
    CheckLocalCache -- Не --> CompleteSetup["completeInitialFolderSetup()"]
    
    CompleteSetup --> CheckAppData{"1. Има ли app-config.json в AppDataFolder?"}
    
    CheckAppData -- Да --> RestoreFromAppData["Възстановяване на конфигурацията<br><i>(БЕЗ модал)</i>"]
    RestoreFromAppData --> LoadNotes
    
    CheckAppData -- Не --> CheckCXNotes{"2. Съществува ли вече папка CX-Notes в Drive?"}
    
    CheckCXNotes -- Да --> ActivateExistingCX["Активиране на намерената CX-Notes и запис в AppData<br><i>(БЕЗ модал)</i>"]
    ActivateExistingCX --> LoadNotes
    
    CheckCXNotes -- Не (Истински 1-ви старт) --> ShowModal["Показване на модал за избор (showInitialDataFolderModal)"]

    %% Избор в модала: само създаване на празна папка.
    %% Бележки от MultiNotes се пренасят с архив (zip), не с миграция от Drive.
    ShowModal --> CreateEmpty["Създаване на празна CX-Notes:<br>1. Създаване на CX-Notes в Drive<br>2. Създаване на начален борд Main<br>3. Запис на app-config.json"]
    CreateEmpty --> LoadNotes

    %% Финал
    LoadNotes --> RenderUIOnline([Скриване на Loader-а: Приложението е заредено])
```

---

### Основни подобрения в новия flow:

1. **Без фалшиви модали за съществуващи потребители:**
   * Дори при изчистен кеш, ново устройство или инкогнито прозорец, след Google вход първо се проверяват `AppDataFolder` и наличната папка `CX-Notes`. Ако потребителят вече има настроени данни, приложението ги зарежда веднага **без да пита нищо**.
2. **Първо вход, после избор:**
   * Модалът се показва **само и единствено** ако акаунтът никога досега не е използван с CX-Notes (няма папка `CX-Notes` и няма `app-config.json`).
3. **Само базови права:**
   * Всички потребители се логват само с безопасни базови права (`drive.file`, `drive.appdata`, `userinfo.email`). Няма миграция от `multinotes_data` и не се иска `drive.readonly` — бележки от MultiNotes се пренасят с архив (zip), разопакован на устройството и зареден от Settings („Load from archive“).
4. **Оптимистичен старт:**
   * При изтекла сесия, но с локални данни в IndexedDB, приложението се отваря веднага с локалните бележки, синхронизацията е спряна (`isSyncSuspended`), а повторният вход става от бутона за режим — без блокиращ логин екран.
5. **Правилен визуален тайминг:**
   * Логин екранът се скрива незабавно след Google входа, а целият процес по проверка се визуализира в лоудъра на приложението.