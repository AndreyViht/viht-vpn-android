package com.pingwin.vpn
import org.junit.Assert.*
import org.junit.Test

class WinkStepsTest {
 @Test fun rapidPresses() {
    val s=WinkSteps()
    repeat(10){i->s.down(1);assertEquals(30000L*(i+1),s.jump(i*100L,0,600000,false));s.up()}
    s.down(-1);assertEquals(270000L,s.jump(1100,0,600000,false))
 }
 @Test fun holdOnce(){
    val s=WinkSteps()
    s.down(1);assertEquals(330000L,s.jump(0,30000,500000,true))
    assertNull(s.jump(2000,310000,500000,true))
    assertNull(s.jump(2100,310000,500000,false))
    s.clear();s.down(-1);assertEquals(0L,s.jump(2500,10000,500000,true))
    s.clear();s.down(1);assertEquals(500000L,s.jump(3000,490000,500000,false))
 }
}
