package dev.yakushevhk.healthcanvas

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performScrollToNode
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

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
    fun fixtureErrorStateCanRecoverThroughSettings() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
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
            down(Offset(width * 0.04f, height * 0.5f))
            up()
        }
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
        composeRule.onNodeWithTag("choiceEMPTY").performClick()
        composeRule.onNodeWithTag("choiceERROR").performClick()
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
        composeRule.onNodeWithTag("choiceIMPERIAL").performClick()

        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalWeight").performClick()
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        assertTrue(textOf("trendSelectedValue").contains(" lb"))

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        composeRule.onNodeWithTag("choiceMETRIC").performClick()
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("vitalWeight").performClick()
        composeRule.onNodeWithTag("healthScreen").performScrollToNode(hasTestTag("metricDetail"))
        waitTag("metricDetail")
        assertTrue(textOf("trendSelectedValue").contains(" kg"))
    }

    @Test
    fun russianExactValuesAndAccessibleErrorCopyRemainLocalized() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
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
        composeRule.onNodeWithTag("choiceERROR").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("errorState")
        composeRule.onNodeWithText("Ошибка синтетического набора").assertIsDisplayed()
        composeRule.onNodeWithText("Повторить").performClick()
        waitTag("activityHero")

        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        composeRule.onNodeWithTag("choiceEN").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodesWithText("Settings").fetchSemanticsNodes().isNotEmpty()
        }
    }

}
