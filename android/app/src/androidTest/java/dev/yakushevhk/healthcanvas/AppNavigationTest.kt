package dev.yakushevhk.healthcanvas

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import dev.yakushevhk.healthcanvas.data.LocaleOption
import dev.yakushevhk.healthcanvas.data.SettingsStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Test

@OptIn(ExperimentalTestApi::class)
class AppNavigationTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    private fun waitTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun isDisabled(tag: String): Boolean =
        composeRule.onNodeWithTag(tag).fetchSemanticsNode().config.contains(SemanticsProperties.Disabled)


    private fun textOf(tag: String): String =
        composeRule.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun moveToLatestDate() {
        repeat(30) {
            if (isDisabled("dateNext")) return
            composeRule.onNodeWithTag("dateNext").performClick()
        }
    }

    private fun scrollNodeIntoView(scrollTag: String, targetTag: String) {
        if (runCatching { composeRule.onNodeWithTag(targetTag).assertIsDisplayed() }.isSuccess) return
        val scrollNode = composeRule.onNodeWithTag(scrollTag)
        runCatching { scrollNode.performScrollToNode(hasTestTag(targetTag)) }
        repeat(12) {
            if (runCatching { composeRule.onNodeWithTag(targetTag).assertIsDisplayed() }.isSuccess) return
            scrollNode.performTouchInput {
                swipeUp(startY = height * 0.78f, endY = height * 0.42f, durationMillis = 250)
            }
            composeRule.waitForIdle()
        }
        repeat(12) {
            if (runCatching { composeRule.onNodeWithTag(targetTag).assertIsDisplayed() }.isSuccess) return
            scrollNode.performTouchInput {
                swipeDown(startY = height * 0.42f, endY = height * 0.78f, durationMillis = 250)
            }
            composeRule.waitForIdle()
        }
        composeRule.onNodeWithTag(targetTag).assertIsDisplayed()
    }

    private fun scrollSettingsToChoice(tag: String) {
        scrollNodeIntoView("settingsScreen", tag)
    }

    @Test
    fun bottomNavReachesAllConsumerTabs() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
    }

    @Test
    fun dateControlsEnforceBoundsAndSurviveRapidTaps() {
        waitTag("activityHero")
        moveToLatestDate()
        composeRule.onNodeWithTag("dateNext").assertIsNotEnabled()
        composeRule.onNodeWithTag("datePrevious").assertIsEnabled()
        repeat(6) { composeRule.onNodeWithTag("datePrevious").performClick() }
        composeRule.onNodeWithTag("datePicker").assertTextEquals("Dec 27, 2025")
        composeRule.onNodeWithTag("datePrevious").assertIsEnabled()
        repeat(6) { composeRule.onNodeWithTag("dateNext").performClick() }
        composeRule.onNodeWithTag("dateNext").assertIsNotEnabled()
        composeRule.onNodeWithTag("activityHero").assertIsDisplayed()
    }

    @Test
    fun dateControlsAndRangesRemainUsable() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("datePrevious").performClick()
        composeRule.onNodeWithTag("dateNext").performClick()
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("rangeMONTH").performClick()
        composeRule.onNodeWithTag("rangeWEEK").performClick()
        composeRule.onNodeWithTag("fitnessScreen").assertIsDisplayed()
    }

    @Test
    fun chartExactValuesAreExpandableAccessibly() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        composeRule.onNodeWithTag("toggleExactValues").performClick()
        waitTag("trendExactTable")
        composeRule.onNodeWithTag("trendExactTable").assertIsDisplayed()
    }

    @Test
    fun perTabScrollPositionIsRestoredAfterTabSwitch() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        waitTag("metricDetail")
        composeRule.onNodeWithTag("metricDetail").assertIsDisplayed()
    }

    @Test
    fun rotationAndRecreationRestoreSelectedTabAndValidDate() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("datePrevious").performClick()
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.activityRule.scenario.recreate()
        waitTag("sleepScreen")
        composeRule.onNodeWithTag("sleepScreen").assertIsDisplayed()
        composeRule.onNodeWithTag("dateNext").assertIsEnabled()
    }


    @Test
    fun vitalSelectionSurvivesTabsSettingsAndRecreation() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        scrollNodeIntoView("healthScreen", "vitalHRV")
        composeRule.onNodeWithTag("vitalHRV").performClick()
        composeRule.onNodeWithTag("vitalHRV").assertIsSelected()

        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalHRV").assertIsSelected()

        scrollNodeIntoView("healthScreen", "vitalSpO2")
        composeRule.onNodeWithTag("vitalSpO2").performClick()
        composeRule.onNodeWithTag("vitalSpO2").assertIsSelected()
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalSpO2").assertIsSelected()

        composeRule.activityRule.scenario.recreate()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalSpO2").assertIsSelected()

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceEMPTY")
        composeRule.onNodeWithTag("choiceEMPTY").performClick()
        scrollSettingsToChoice("choiceNORMAL")
        composeRule.onNodeWithTag("choiceNORMAL").performClick()
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalSpO2").assertIsSelected()
    }

    @Test
    fun sleepSummaryNamesActualRecordedNightWhenSelectedDayIsMissing() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceSPARSE")
        composeRule.onNodeWithTag("choiceSPARSE").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
        repeat(4) { composeRule.onNodeWithTag("datePrevious").performClick() }
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.onNodeWithText("No sleep recorded for the selected day · showing Dec 28, 2025", substring = true).assertIsDisplayed()

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceNORMAL")
        composeRule.onNodeWithTag("choiceNORMAL").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("activityHero")
    }

    @Test
    fun fixtureErrorStateCanRecoverThroughSettings() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceERROR")
        composeRule.onNodeWithTag("choiceERROR").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("errorState")
        composeRule.onNodeWithTag("retryButton").performClick()
        waitTag("activityHero")
    }

    @Test
    fun chartTapScrubSelectsVisibleNearestCivilDay() {
        waitTag("activityHero")
        moveToLatestDate()
        waitTag("trendChart")
        val chartNode = composeRule.onNodeWithTag("trendChart").fetchSemanticsNode()
        val compactDescription = chartNode.config[SemanticsProperties.ContentDescription].joinToString(" ")
        assertTrue(compactDescription.length < 240)
        assertTrue(chartNode.config.contains(SemanticsActions.CustomActions))
        val before = textOf("trendSelectedValue")
        composeRule.onNodeWithTag("trendChart").performTouchInput {
            click(Offset(width * 0.25f, height * 0.5f))
        }
        composeRule.waitForIdle()
        val after = textOf("trendSelectedValue")
        assertNotEquals(before, after)
        composeRule.onNodeWithTag("toggleExactValues").performClick()
        waitTag("trendExactTable")
        composeRule.onNodeWithTag("trendExactTable").assertIsDisplayed()
    }

    @Test
    fun rapidFixtureModeSwitchesResolveToLatestNormalState() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceEMPTY")
        composeRule.onNodeWithTag("choiceEMPTY").performClick()
        scrollSettingsToChoice("choiceERROR")
        composeRule.onNodeWithTag("choiceERROR").performClick()
        scrollSettingsToChoice("choiceNORMAL")
        composeRule.onNodeWithTag("choiceNORMAL").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("activityHero")
        composeRule.onNodeWithTag("activityHero").assertIsDisplayed()
    }


    @Test
    fun unitChangesUpdateExactChartValues() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceIMPERIAL")
        composeRule.onNodeWithTag("choiceIMPERIAL").performClick()

        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("vitalWeight"))
        waitTag("vitalWeight")
        composeRule.onNodeWithTag("vitalWeight").performClick()
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        assertTrue(textOf("trendSelectedValue").contains(" lb"))

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceMETRIC")
        composeRule.onNodeWithTag("choiceMETRIC").performClick()
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("vitalWeight"))
        waitTag("vitalWeight")
        composeRule.onNodeWithTag("vitalWeight").performClick()
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        assertTrue(textOf("trendSelectedValue").contains(" kg"))
    }


    @Test
    fun hypnogramHasCompactSemanticsActionsAndExactEntries() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.onNodeWithTag("sleepScreen").performScrollToNode(hasTestTag("hypnogram"))
        waitTag("hypnogram")
        val node = composeRule.onNodeWithTag("hypnogram").fetchSemanticsNode()
        val description = node.config[SemanticsProperties.ContentDescription].joinToString(" ")
        assertTrue(description.length < 240)
        assertTrue(description.contains("sleep stage entries have positive timed intervals"))
        assertTrue(node.config.contains(SemanticsActions.CustomActions))
        assertTrue(node.config[SemanticsProperties.StateDescription].isNotBlank())
        scrollNodeIntoView("sleepScreen", "hypnogramSelectedStage")
        val beforeKey = textOf("hypnogramSelectedStage")
        composeRule.onNodeWithTag("hypnogram").performSemanticsAction(SemanticsActions.RequestFocus)
        composeRule.onNodeWithTag("hypnogram").performKeyInput { pressKey(Key.DirectionLeft) }
        val afterKey = textOf("hypnogramSelectedStage")
        assertNotEquals(beforeKey, afterKey)
        composeRule.onNodeWithTag("sleepScreen").performScrollToNode(hasTestTag("hypnogramTable"))
        waitTag("hypnogramTable")
        composeRule.onNodeWithTag("hypnogramTable").assertIsDisplayed()
    }

    @Test
    fun monthWorkoutsAreScrollableAsLazyRows() {
        waitTag("activityHero")
        moveToLatestDate()
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("rangeMONTH").performClick()
        composeRule.onNodeWithTag("fitnessScreen").performScrollToNode(hasTestTag("workout0"))
        waitTag("workout0")
        composeRule.onNodeWithTag("workout0").assertIsDisplayed()
        composeRule.onNodeWithTag("fitnessScreen").performScrollToNode(hasTestTag("workout3"))
        waitTag("workout3")
        composeRule.onNodeWithTag("workout3").assertIsDisplayed()
    }


    @Test
    fun edgeAndOverlapFixtureModesExposeTruthfulSyntheticStates() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceEDGE_SLEEP")
        composeRule.onNodeWithTag("choiceEDGE_SLEEP").performClick()
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.onNodeWithTag("sleepScreen").performScrollToNode(hasTestTag("hypnogram"))
        waitTag("hypnogram")
        val edgeNode = composeRule.onNodeWithTag("hypnogram").fetchSemanticsNode()
        val edgeDescription = edgeNode.config[SemanticsProperties.ContentDescription].joinToString(" ")
        assertTrue(edgeDescription.contains("45 of 48 sleep stage entries have positive timed intervals"))
        assertTrue(edgeDescription.length < 240)
        composeRule.onNodeWithTag("sleepScreen").performScrollToNode(hasTestTag("hypnogramTable"))
        waitTag("hypnogramTable")
        assertTrue(composeRule.onAllNodesWithText("Out of bed").fetchSemanticsNodes().isNotEmpty())
        assertTrue(composeRule.onAllNodesWithText("Unknown (UNKNOWN_KIND)").fetchSemanticsNodes().isNotEmpty())

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceOVERLAP")
        composeRule.onNodeWithTag("choiceOVERLAP").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("errorState")
        composeRule.onNodeWithText("overlapping sleep stages", substring = true).assertIsDisplayed()

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceNORMAL")
        composeRule.onNodeWithTag("choiceNORMAL").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("activityHero")
    }

    @Test
    fun comparisonCardsExposeExactCoverageAndKeepZeroDistinctFromMissing() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceZERO")
        composeRule.onNodeWithTag("choiceZERO").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")

        scrollNodeIntoView("todayScreen", "comparisonSTEPS")
        composeRule.onNodeWithTag("comparisonSTEPS").assertIsDisplayed()
        scrollNodeIntoView("todayScreen", "comparisonSLEEP_DURATION")
        composeRule.onNodeWithTag("comparisonSLEEP_DURATION").assertIsDisplayed()
        scrollNodeIntoView("todayScreen", "comparisonRESTING_HR")
        composeRule.onNodeWithTag("comparisonRESTING_HR").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithText("0 steps", substring = true).fetchSemanticsNodes().isNotEmpty())
        assertTrue(composeRule.onAllNodesWithText("2/2 recorded", substring = true).fetchSemanticsNodes().isNotEmpty())
        scrollNodeIntoView("todayScreen", "comparisonDetailsToggleSTEPS2")
        composeRule.onNodeWithTag("comparisonDetailsToggleSTEPS2").performClick()
        waitTag("comparisonExactSTEPS2")
        composeRule.onNodeWithTag("comparisonExactSTEPS2").assertTextEquals("2/2 measured · 0 absent values · 0 gap days · 0 outside · 0 invalid")
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
        scrollNodeIntoView("todayScreen", "comparisonSTEPS")
        composeRule.onNodeWithTag("comparisonExactSTEPS2").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithText("No measured value", substring = true).fetchSemanticsNodes().isNotEmpty())
        assertTrue(composeRule.onAllNodesWithText("Source:", substring = true).fetchSemanticsNodes().isNotEmpty())

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceNORMAL")
        composeRule.onNodeWithTag("choiceNORMAL").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
        scrollNodeIntoView("todayScreen", "activityHero")
        composeRule.onNodeWithTag("activityHero").assertIsDisplayed()
    }

    @Test
    fun russianExactValuesAndAccessibleErrorCopyRemainLocalized() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceRU")
        composeRule.onNodeWithTag("choiceRU").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Настройки").fetchSemanticsNodes().isNotEmpty()
        }

        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        composeRule.onNodeWithTag("toggleExactValues").performClick()
        waitTag("trendExactTable")
        composeRule.onNodeWithText("Скрыть точные значения").assertIsDisplayed()

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceERROR")
        composeRule.onNodeWithTag("choiceERROR").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("errorState")
        composeRule.onNodeWithText("Ошибка синтетического набора").assertIsDisplayed()
        composeRule.onNodeWithText("Повторить").performClick()
        waitTag("activityHero")

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        scrollSettingsToChoice("choiceEN")
        composeRule.onNodeWithText("English").performClick()
        composeRule.onNodeWithTag("choiceEN").assertIsSelected()
        runBlocking {
            withTimeout(5_000) {
                SettingsStore(composeRule.activity.application).selection.first { it.locale == LocaleOption.EN }
            }
        }
        composeRule.activityRule.scenario.recreate()
        waitTag("settingsScreen")
        composeRule.onNodeWithTag("choiceEN").assertIsSelected()
    }

}
